/**
 * Offline-tolerant writes for the Supabase client.
 *
 * `kaizenFetch` is handed to `createClient(..., { global: { fetch } })`, so every
 * `supabase.from(...)` call site benefits without being touched:
 *
 *  - Mutations that cannot reach the server (browser offline / network error) and
 *    don't need a row back are queued in localStorage and answered with a
 *    synthetic 2xx, so the UI keeps its optimistic state.
 *  - The queue is replayed strictly in order, one request at a time, with a FRESH
 *    access token whenever the app regains connectivity.
 *  - Anything that fails and could not be queued raises a `kaizen:save-error`
 *    window event so the user is told instead of silently losing the change.
 *
 * This module deliberately does not import `@/lib/supabase` (supabase.ts imports
 * this file); the client is injected through `initOfflineSync`.
 */
import type { Session, SupabaseClient } from "@supabase/supabase-js"

// ---------------------------------------------------------------------------
// Types & constants
// ---------------------------------------------------------------------------

export interface QueueItem {
  id: string
  /** Signed-in user at enqueue time. Items are never replayed for anyone else. */
  userId: string
  method: string
  url: string
  /** Request headers WITHOUT Authorization (see `captureHeaders`). */
  headers: Record<string, string>
  body: string | null
  createdAt: number
  attempts: number
}

export interface SyncState {
  /** Browser reports online AND the last request to the server did not fail at the network level. */
  online: boolean
  /** Number of queued writes waiting to be replayed. */
  pending: number
  syncing: boolean
  lastError: string | null
  /** Timestamp of the last run that drained the queue after sending at least one write (0 = never). */
  drainedAt: number
}

export const SAVE_ERROR_EVENT = "kaizen:save-error"

const STORAGE_KEY = "kaizen:offline-queue:v1"
const MAX_QUEUE = 500
/** A change the server keeps failing (5xx) is dropped after this many tries so it can't block the queue forever. */
const MAX_ATTEMPTS = 10
const REPLAY_INTERVAL_MS = 30_000
const ERROR_DEDUPE_MS = 5_000
const REPLAY_TIMEOUT_MS = 20_000
const LOCK_NAME = "kaizen-offline-replay"
const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"])

// ---------------------------------------------------------------------------
// Tiny external store (useSyncExternalStore-compatible)
// ---------------------------------------------------------------------------

function navigatorOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false
}

let reachable = true
let state: SyncState = {
  online: navigatorOnline(),
  pending: 0,
  syncing: false,
  lastError: null,
  drainedAt: 0,
}
const listeners = new Set<() => void>()

function setState(patch: Partial<SyncState>): void {
  const next = { ...state, ...patch }
  const changed = (Object.keys(next) as (keyof SyncState)[]).some(
    (key) => next[key] !== state[key]
  )
  if (!changed) return
  state = next // new object identity only on real change, as getSnapshot requires
  listeners.forEach((listener) => listener())
}

export function subscribeSyncState(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getSyncState(): SyncState {
  return state
}

function refreshOnline(): void {
  setState({ online: navigatorOnline() && reachable })
}

function markReachable(): void {
  reachable = true
  refreshOnline()
}

function markUnreachable(): void {
  reachable = false
  refreshOnline()
}

// ---------------------------------------------------------------------------
// Persistence (localStorage, with an in-memory fallback)
// ---------------------------------------------------------------------------

let memoryQueue: QueueItem[] = []

function isQueueItem(value: unknown): value is QueueItem {
  if (typeof value !== "object" || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v.id === "string" &&
    typeof v.userId === "string" &&
    typeof v.method === "string" &&
    typeof v.url === "string" &&
    typeof v.headers === "object" &&
    v.headers !== null &&
    (typeof v.body === "string" || v.body === null) &&
    typeof v.createdAt === "number" &&
    typeof v.attempts === "number"
  )
}

/** Set once localStorage can't be written; from then on the in-memory copy is authoritative. */
let storageFailed = false

/** localStorage is the source of truth (other tabs share it); memory is the fallback. */
function readQueue(): QueueItem[] {
  if (storageFailed) return memoryQueue
  let raw: string | null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    storageFailed = true
    return memoryQueue
  }
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isQueueItem) : []
  } catch {
    return [] // corrupt payload: treat as empty
  }
}

function writeQueue(items: QueueItem[]): void {
  memoryQueue = items
  try {
    if (items.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage unavailable or full: the in-memory copy still works for this page load.
    storageFailed = true
  }
  setState({ pending: items.length })
}

function removeItem(id: string): void {
  writeQueue(readQueue().filter((item) => item.id !== id))
}

function bumpAttempts(id: string): void {
  writeQueue(
    readQueue().map((item) =>
      item.id === id ? { ...item, attempts: item.attempts + 1 } : item
    )
  )
}

export function getQueueSize(): number {
  return readQueue().length
}

/** Drop every queued write. Called on sign-out / account deletion. */
export function clearOfflineQueue(): void {
  writeQueue([])
}

// ---------------------------------------------------------------------------
// Save-error events
// ---------------------------------------------------------------------------

const recentErrors = new Map<string, number>()

function emitSaveError(message: string): void {
  const now = Date.now()
  const last = recentErrors.get(message)
  if (last !== undefined && now - last < ERROR_DEDUPE_MS) return // don't spam
  recentErrors.set(message, now)
  setState({ lastError: message })
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(SAVE_ERROR_EVENT, { detail: { message } })
    )
  }
}

// ---------------------------------------------------------------------------
// Request classification helpers
// ---------------------------------------------------------------------------

interface SyncConfig {
  /** Project URL, e.g. https://xyz.supabase.co */
  url: string
  anonKey: string
}

let client: SupabaseClient | null = null
let config: SyncConfig | null = null

function isNetworkError(err: unknown): boolean {
  // fetch() rejects with a TypeError for network failures; aborts are
  // DOMExceptions and must be left alone (the caller cancelled on purpose).
  return err instanceof TypeError
}

function parseUrl(input: RequestInfo | URL): URL | null {
  try {
    if (typeof input === "string") return new URL(input)
    if (input instanceof URL) return input
  } catch {
    return null
  }
  return null // `Request` objects: pass straight through (supabase-js never sends them)
}

type RequestKind = "rest-mutation" | "rpc" | "other"

function classify(url: URL | null, method: string): RequestKind {
  if (!url) return "other"
  if (config && url.origin !== new URL(config.url).origin) return "other"
  if (url.pathname.startsWith("/rest/v1/rpc/")) return "rpc"
  if (url.pathname.startsWith("/rest/v1/") && MUTATING_METHODS.has(method)) {
    return "rest-mutation"
  }
  return "other"
}

/**
 * Header snapshot for the queue. Authorization is stripped on purpose: a stored
 * JWT would be stale (expired) by replay time and would be a long-lived
 * credential sitting in localStorage. Replay always injects a fresh token.
 */
function captureHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {}
  headers.forEach((value, key) => {
    if (key.toLowerCase() !== "authorization") out[key.toLowerCase()] = value
  })
  return out
}

function userIdFromAuthHeader(value: string | null): string | null {
  if (!value) return null
  const parts = value.replace(/^Bearer\s+/i, "").split(".")
  if (parts.length !== 3) return null
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/")
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4)
    const payload: unknown = JSON.parse(atob(padded))
    if (typeof payload === "object" && payload !== null) {
      const sub = (payload as Record<string, unknown>).sub
      if (typeof sub === "string" && sub) return sub
    }
  } catch {
    // fall through
  }
  return null // e.g. the anon key (no `sub`): caller falls back to the session
}

async function resolveUserId(headers: Headers): Promise<string | null> {
  const fromJwt = userIdFromAuthHeader(headers.get("authorization"))
  if (fromJwt) return fromJwt
  if (!client) return null
  try {
    const { data } = await client.auth.getSession()
    return data.session?.user.id ?? null
  } catch {
    return null
  }
}

/**
 * Insert-then-select style requests need the server's row back, which a
 * synthetic empty response can't provide (the UI would get `null` data and e.g.
 * lose the generated id). Those are never queued.
 */
function needsReturnedRow(headers: Headers): boolean {
  const prefer = headers.get("prefer") ?? ""
  const accept = headers.get("accept") ?? ""
  return (
    prefer.includes("return=representation") ||
    accept.includes("application/vnd.pgrst.object+json")
  )
}

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// ---------------------------------------------------------------------------
// The fetch wrapper
// ---------------------------------------------------------------------------

/** Real fetch plus reachability bookkeeping. Resolved lazily so tests can stub it. */
async function trackedFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  try {
    const res = await globalThis.fetch(input, init)
    markReachable()
    return res
  } catch (err) {
    if (isNetworkError(err)) markUnreachable()
    throw err
  }
}

export async function kaizenFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const url = parseUrl(input)
  const method = (init?.method ?? "GET").toUpperCase()
  const kind = classify(url, method)

  if (kind !== "rest-mutation" || !url) return trackedFetch(input, init)

  const headers = new Headers(init?.headers)
  const body = init?.body ?? null

  // --- Try the network (unless the browser already knows we're offline) ---
  let networkError: unknown
  if (!navigatorOnline()) {
    networkError = new TypeError("Failed to fetch (offline)")
    markUnreachable()
  } else {
    try {
      const res = await trackedFetch(input, init)
      // Other 4xx (400, 404, 409, 422...) are answers the calling code handles
      // itself, so only surface the ones the user can't see otherwise.
      if (!res.ok && (res.status >= 500 || [401, 403, 408, 429].includes(res.status))) {
        emitSaveError(`Couldn't save a change (error ${res.status}).`)
      }
      return res
    } catch (err) {
      if (!isNetworkError(err)) throw err
      networkError = err
    }
  }

  // --- Network failure: queue if we can, otherwise tell the user ---
  const queueable = typeof body === "string" || body === null
  if (queueable && !needsReturnedRow(headers)) {
    const userId = await resolveUserId(headers)
    if (userId) {
      enqueue({
        id: newId(),
        userId,
        method,
        url: url.toString(),
        headers: captureHeaders(headers),
        body,
        createdAt: Date.now(),
        attempts: 0,
      })
      return new Response(null, {
        status: method === "POST" ? 201 : 204,
        headers: { "x-kaizen-queued": "1" },
      })
    }
  }

  emitSaveError("You're offline — that change wasn't saved.")
  throw networkError
}

function enqueue(item: QueueItem): void {
  const queue = readQueue()
  queue.push(item)
  if (queue.length > MAX_QUEUE) {
    queue.splice(0, queue.length - MAX_QUEUE) // drop the oldest
    emitSaveError("Too many offline changes — the oldest ones were dropped.")
  }
  writeQueue(queue)
  scheduleReplay()
}

// ---------------------------------------------------------------------------
// Replay
// ---------------------------------------------------------------------------

type Outcome = "ok" | "retry" | "unauthorized" | "reject"

async function sendItem(item: QueueItem, token: string): Promise<{
  outcome: Outcome
  status: number
}> {
  if (!config) return { outcome: "retry", status: 0 }
  const headers = new Headers(item.headers)
  headers.set("apikey", config.anonKey)
  headers.set("authorization", `Bearer ${token}`)
  try {
    const res = await trackedFetch(item.url, {
      method: item.method,
      headers,
      body: item.body,
      signal:
        typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
          ? AbortSignal.timeout(REPLAY_TIMEOUT_MS)
          : undefined,
    })
    const { status } = res
    if (res.ok) return { outcome: "ok", status }
    if (status === 401) return { outcome: "unauthorized", status }
    if (status === 408 || status === 429 || status >= 500) {
      return { outcome: "retry", status }
    }
    return { outcome: "reject", status } // 400/403/409/…: retrying can't help
  } catch {
    return { outcome: "retry", status: 0 } // network error, timeout, abort
  }
}

async function currentSession(): Promise<Session | null> {
  if (!client) return null
  try {
    // getSession refreshes an expired token; we never use the one stored in the queue.
    const { data } = await client.auth.getSession()
    return data.session
  } catch {
    return null
  }
}

async function runReplay(): Promise<void> {
  if (!readQueue().length) return
  setState({ syncing: true })
  let sent = 0
  try {
    const session = await currentSession()
    if (!session) return // not signed in (yet); items stay put
    const userId = session.user.id
    let token = session.access_token
    let refreshedOnce = false

    for (;;) {
      const item = readQueue()[0] // re-read each time: other tabs may have changed it
      if (!item) break

      // Never send user A's offline writes as user B.
      if (item.userId !== userId) {
        removeItem(item.id)
        continue
      }

      const { outcome, status } = await sendItem(item, token)
      if (outcome === "ok") {
        removeItem(item.id) // only after a 2xx, so a crash mid-flight keeps the item
        sent++
      } else if (outcome === "reject") {
        removeItem(item.id)
        emitSaveError(
          `A change made while offline couldn't be saved (error ${status}) and was discarded.`
        )
      } else if (outcome === "unauthorized" && !refreshedOnce) {
        refreshedOnce = true
        const refreshed = await client?.auth.refreshSession()
        const next = refreshed?.data.session
        if (!next || next.user.id !== userId) break
        token = next.access_token
      } else {
        // retry / second 401: keep the item and stop so ordering is preserved.
        if (outcome === "retry" && item.attempts + 1 >= MAX_ATTEMPTS) {
          removeItem(item.id)
          emitSaveError(
            `A change made while offline kept failing (error ${status}) and was discarded.`
          )
          continue
        }
        if (outcome === "retry") bumpAttempts(item.id)
        break
      }
    }
  } finally {
    setState({
      syncing: false,
      pending: readQueue().length,
      ...(sent > 0 && !readQueue().length ? { drainedAt: Date.now() } : {}),
    })
  }
}

let replaying = false

/** Replay the queue now. Safe to call from anywhere, any time; overlapping calls are no-ops. */
export async function replayQueue(): Promise<void> {
  if (replaying || !client || !navigatorOnline() || !readQueue().length) return
  replaying = true
  try {
    // Cross-tab guard: two tabs sharing one localStorage queue must not both replay it.
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined
    if (locks) {
      await locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
        if (lock) await runReplay()
      })
    } else {
      await runReplay()
    }
  } finally {
    replaying = false
  }
}

function scheduleReplay(): void {
  // Deferred so enqueue() can't recurse into a replay synchronously, and so we
  // never call auth.getSession() from inside an auth-state callback (deadlock).
  setTimeout(() => void replayQueue(), 0)
}

/** When flagged unreachable but the browser says online, check whether the server is back. */
async function probeServer(): Promise<void> {
  if (!config || reachable || !navigatorOnline()) return
  try {
    await trackedFetch(`${config.url}/auth/v1/health`, {
      headers: { apikey: config.anonKey },
    })
  } catch {
    // still unreachable; trackedFetch already recorded that
  }
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

let initialised = false

/** Called once from supabase.ts after the client exists. */
export function initOfflineSync(
  supabase: SupabaseClient,
  cfg: SyncConfig
): void {
  if (initialised) return
  initialised = true
  client = supabase
  config = cfg
  setState({ pending: readQueue().length })

  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") clearOfflineQueue()
    else if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
      scheduleReplay() // app start, once the session is known
    }
  })

  if (typeof window === "undefined") return
  window.addEventListener("online", () => {
    reachable = true
    refreshOnline()
    scheduleReplay()
  })
  window.addEventListener("offline", refreshOnline)
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) setState({ pending: readQueue().length })
  })
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void probeServer()
      scheduleReplay()
    }
  })
  window.setInterval(() => {
    void probeServer()
    void replayQueue()
  }, REPLAY_INTERVAL_MS)
}
