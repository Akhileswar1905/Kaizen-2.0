import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"
import { addDays, format, parseISO, subDays } from "date-fns"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/contexts/AuthContext"
import { useWorkspace } from "@/contexts/WorkspaceContext"
import { useSecondBrain } from "@/hooks/useSecondBrain"
import type { BrainItem } from "@/lib/brain/items"
import { extractText, plainText } from "@/lib/brain/extract"
import {
  customPageKindLabel,
  customViewId,
  type ActiveView,
  type CustomPage,
} from "@/lib/workspace"

/**
 * One flat list of everything the user has, for search, related items and the
 * daily pulse. Nothing is fetched until a component calls the hook; all
 * callers share one request set and a 60 second cache per user.
 */

type Row = Record<string, unknown>
type Source =
  | "notes"
  | "projects"
  | "todos"
  | "journals"
  | "habits"
  | "learning"
  | "expenses"

interface LoadContext {
  userId: string
  /** Where projects without a custom page of their own open. */
  projectsView: ActiveView
}

const TTL_MS = 60_000
/** After every query failed (offline, server down) wait before trying again on its own. */
const RETRY_AFTER_FAILURE_MS = 15_000
const EMPTY: BrainItem[] = []

// ---------------------------------------------------------------------------
// Row helpers
// ---------------------------------------------------------------------------

const text = (value: unknown): string =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : ""

const words = (...values: unknown[]): string[] =>
  values
    .map((value) => text(value).replace(/_/g, " ").trim().toLowerCase())
    .filter(Boolean)

const ymd = (date: Date) => format(date, "yyyy-MM-dd")

async function rows(
  query: PromiseLike<{ data: Row[] | null; error: unknown }>
): Promise<Row[]> {
  const { data, error } = await query
  if (error) throw error
  return data ?? []
}

// ---------------------------------------------------------------------------
// Loaders: one per source, each throws on failure so allSettled can isolate it
// ---------------------------------------------------------------------------

async function loadNotes({ userId }: LoadContext): Promise<BrainItem[]> {
  const [notes, folders] = await Promise.allSettled([
    rows(
      supabase
        .from("notes")
        .select("id, title, content, tag, folder_id, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(500)
    ),
    rows(supabase.from("note_folders").select("id, name").eq("user_id", userId)),
  ])
  if (notes.status === "rejected") throw notes.reason
  const folderNames = new Map<string, string>(
    folders.status === "fulfilled"
      ? folders.value.map((row) => [text(row.id), text(row.name)] as const)
      : []
  )
  return notes.value.map((row): BrainItem => {
    const folderId = text(row.folder_id)
    return {
      id: `note:${text(row.id)}`,
      kind: "note",
      ref: text(row.id),
      title: text(row.title) || "Untitled note",
      body: plainText(row.content),
      tags: words(row.tag, folderNames.get(folderId)),
      date: text(row.created_at) || undefined,
      view: "notes",
      parentRef: folderId || undefined,
    }
  })
}

async function loadProjects({ userId, projectsView }: LoadContext): Promise<BrainItem[]> {
  const [projects, tasks] = await Promise.allSettled([
    rows(
      supabase
        .from("projects")
        .select("id, name, description, status, priority, custom_page_id, updated_at")
        .eq("user_id", userId)
        .limit(200)
    ),
    rows(
      supabase
        .from("project_tasks")
        .select("id, project_id, title, description, status, due_date, updated_at")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(800)
    ),
  ])
  if (projects.status === "rejected" && tasks.status === "rejected") throw projects.reason

  const viewOf = new Map<string, ActiveView>()
  const items: BrainItem[] = []
  if (projects.status === "fulfilled") {
    for (const row of projects.value) {
      const pageId = text(row.custom_page_id)
      const view = pageId ? customViewId(pageId) : projectsView
      viewOf.set(text(row.id), view)
      items.push({
        id: `project:${text(row.id)}`,
        kind: "project",
        ref: text(row.id),
        title: text(row.name) || "Untitled project",
        body: plainText(row.description),
        tags: words(row.status, row.priority),
        date: text(row.updated_at) || undefined,
        view,
      })
    }
  }
  if (tasks.status === "fulfilled") {
    for (const row of tasks.value) {
      const projectId = text(row.project_id)
      items.push({
        id: `task:${text(row.id)}`,
        kind: "task",
        ref: text(row.id),
        title: text(row.title) || "Untitled task",
        body: plainText(row.description),
        tags: words(row.status),
        date: text(row.updated_at) || text(row.due_date) || undefined,
        view: viewOf.get(projectId) ?? projectsView,
        parentRef: projectId || undefined,
      })
    }
  }
  return items
}

async function loadTodos({ userId }: LoadContext): Promise<BrainItem[]> {
  const now = new Date()
  const data = await rows(
    supabase
      .from("daily_todos")
      .select("id, title, description, completed, date")
      .eq("user_id", userId)
      .gte("date", ymd(subDays(now, 90)))
      .lte("date", ymd(addDays(now, 30)))
      .order("date", { ascending: false })
      .limit(800)
  )
  return data.map((row): BrainItem => ({
    id: `todo:${text(row.id)}`,
    kind: "todo",
    ref: text(row.id),
    title: text(row.title) || "Untitled task",
    body: plainText(row.description),
    tags: row.completed ? ["done"] : [],
    date: text(row.date) || undefined,
    view: "planner",
  }))
}

async function loadJournals({ userId }: LoadContext): Promise<BrainItem[]> {
  const data = await rows(
    supabase
      .from("journals")
      .select("entry_date, content")
      .eq("user_id", userId)
      .gte("entry_date", ymd(subDays(new Date(), 365)))
      .order("entry_date", { ascending: false })
      .limit(400)
  )
  const items: BrainItem[] = []
  for (const row of data) {
    const date = text(row.entry_date)
    const body = plainText(row.content)
    if (!date || !body) continue
    let label = date
    try {
      label = format(parseISO(date), "d MMMM yyyy")
    } catch {
      // Keep the raw date if it isn't parseable.
    }
    items.push({
      id: `journal:${date}`,
      kind: "journal",
      ref: date,
      title: `Journal · ${label}`,
      body,
      tags: [],
      date,
      view: "journal",
    })
  }
  return items
}

async function loadHabits({ userId }: LoadContext): Promise<BrainItem[]> {
  const data = await rows(
    supabase.from("habits").select("id, title, description, is_archived").eq("user_id", userId)
  )
  return data
    .filter((row) => !row.is_archived)
    .map((row): BrainItem => ({
      id: `habit:${text(row.id)}`,
      kind: "habit",
      ref: text(row.id),
      title: text(row.title) || "Untitled habit",
      body: plainText(row.description),
      tags: [],
      view: "habits",
    }))
}

async function loadLearning({ userId }: LoadContext): Promise<BrainItem[]> {
  const data = await rows(
    supabase
      .from("learning_checklist_items")
      .select("id, category, title, description, is_completed")
      .eq("user_id", userId)
      .limit(600)
  )
  return data.map((row): BrainItem => ({
    id: `learning:${text(row.id)}`,
    kind: "learning",
    ref: text(row.id),
    title: text(row.title) || "Untitled item",
    body: plainText(row.description),
    tags: [...words(row.category), ...(row.is_completed ? ["done"] : [])],
    view: "learning-checklist",
  }))
}

async function loadExpenses({ userId }: LoadContext): Promise<BrainItem[]> {
  const data = await rows(
    supabase
      .from("expenses")
      .select("id, title, amount, category, type, date")
      .eq("user_id", userId)
      .gte("date", ymd(subDays(new Date(), 180)))
      .order("date", { ascending: false })
      .limit(600)
  )
  return data.map((row): BrainItem => {
    const category = text(row.category)
    return {
      id: `expense:${text(row.id)}`,
      kind: "expense",
      ref: text(row.id),
      title: text(row.title) || category || "Expense",
      body: [category, text(row.type), text(row.amount)].filter(Boolean).join(" "),
      tags: words(category, row.type),
      date: text(row.date) || undefined,
      view: "finance",
    }
  })
}

const LOADERS: [Source, (ctx: LoadContext) => Promise<BrainItem[]>][] = [
  ["notes", loadNotes],
  ["projects", loadProjects],
  ["todos", loadTodos],
  ["journals", loadJournals],
  ["habits", loadHabits],
  ["learning", loadLearning],
  ["expenses", loadExpenses],
]

// ---------------------------------------------------------------------------
// Module-level store: shared by every caller of the hook
// ---------------------------------------------------------------------------

interface Store {
  /** Whose data the sources below belong to. */
  userId: string | null
  sources: Partial<Record<Source, BrainItem[]>>
  items: BrainItem[]
  loading: boolean
  /** The user for whom at least one load attempt has finished. */
  loadedFor: string | null
}

const EMPTY_STORE: Store = {
  userId: null,
  sources: {},
  items: EMPTY,
  loading: false,
  loadedFor: null,
}

let store: Store = EMPTY_STORE
let fetchedAt = 0
let lastFailureAt = 0
let generation = 0
let inflight: { userId: string; promise: Promise<void> } | null = null
let lastContext: LoadContext | null = null
const listeners = new Set<() => void>()

function setStore(next: Store) {
  store = next
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const getSnapshot = () => store

function flatten(sources: Partial<Record<Source, BrainItem[]>>): BrainItem[] {
  return LOADERS.flatMap(([name]) => sources[name] ?? EMPTY)
}

async function run(context: LoadContext, mine: number) {
  const settled = await Promise.allSettled(LOADERS.map(([, load]) => load(context)))
  if (mine !== generation) return // reset or superseded while we were waiting
  inflight = null

  const sources = { ...store.sources }
  let anyOk = false
  settled.forEach((result, index) => {
    // A failed source keeps whatever it had before.
    if (result.status === "fulfilled") {
      sources[LOADERS[index][0]] = result.value
      anyOk = true
    }
  })
  if (anyOk) {
    fetchedAt = Date.now()
    lastFailureAt = 0
  } else {
    lastFailureAt = Date.now()
  }
  setStore({
    userId: context.userId,
    sources,
    items: anyOk ? flatten(sources) : store.items,
    loading: false,
    loadedFor: context.userId,
  })
}

function loadIndex(context: LoadContext, force: boolean): Promise<void> {
  lastContext = context
  const sameUser = store.userId === context.userId
  if (!force && sameUser) {
    if (Date.now() - fetchedAt < TTL_MS) return Promise.resolve()
    if (inflight?.userId === context.userId) return inflight.promise
    if (Date.now() - lastFailureAt < RETRY_AFTER_FAILURE_MS) return Promise.resolve()
  }
  if (!force && inflight?.userId === context.userId) return inflight.promise

  const mine = ++generation
  if (!sameUser) {
    fetchedAt = 0
    lastFailureAt = 0
    setStore({ ...EMPTY_STORE, userId: context.userId, loading: true })
  } else {
    setStore({ ...store, loading: true })
  }
  const promise = run(context, mine)
  inflight = { userId: context.userId, promise }
  return promise
}

/** Drops everything cached (sign-out, user change). */
function resetIndex() {
  if (store === EMPTY_STORE && !inflight) return
  generation++
  inflight = null
  fetchedAt = 0
  lastFailureAt = 0
  lastContext = null
  setStore(EMPTY_STORE)
}

/**
 * Call after writing something the index should know about (e.g. a quick
 * capture). If the index is in use it refreshes now; otherwise the next
 * caller fetches fresh data.
 */
export function invalidateBrainIndex(): void {
  fetchedAt = 0
  if (listeners.size > 0 && lastContext) void loadIndex(lastContext, true)
}

// ---------------------------------------------------------------------------
// Custom pages come from the workspace (already loaded), so no query for them
// ---------------------------------------------------------------------------

const pageItems = new WeakMap<CustomPage, BrainItem>()

function pageToItem(page: CustomPage): BrainItem {
  let item = pageItems.get(page)
  if (!item) {
    item = {
      id: `page:${page.id}`,
      kind: "page",
      ref: page.id,
      title: page.title || "Untitled page",
      body: extractText(page.content),
      tags: [customPageKindLabel(page.kind).toLowerCase()],
      date: page.updated_at || page.created_at || undefined,
      view: customViewId(page.id),
    }
    pageItems.set(page, item)
  }
  return item
}

// ---------------------------------------------------------------------------
// The hook
// ---------------------------------------------------------------------------

export function useBrainIndex(): {
  items: BrainItem[]
  /** True until the first load for this user has finished (and while a refresh is running). */
  loading: boolean
  reload: () => void
} {
  const { user } = useAuth()
  const { enabled } = useSecondBrain()
  const { customPages } = useWorkspace()
  const userId = user?.id ?? null
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)

  const projectsView = useMemo<ActiveView>(() => {
    const page = customPages.find((item) => item.kind === "projects")
    return page ? customViewId(page.id) : "dashboard"
  }, [customPages])

  useEffect(() => {
    if (!userId) {
      resetIndex()
      return
    }
    if (!enabled) return
    void loadIndex({ userId, projectsView }, false)
  }, [enabled, userId, projectsView])

  const reload = useCallback(() => {
    if (enabled && userId) void loadIndex({ userId, projectsView }, true)
  }, [enabled, userId, projectsView])

  const fetched = snapshot.userId === userId ? snapshot.items : EMPTY
  const pages = useMemo(() => customPages.map(pageToItem), [customPages])
  const items = useMemo(
    () => (enabled && userId ? [...pages, ...fetched] : EMPTY),
    [enabled, userId, pages, fetched]
  )

  const loading =
    enabled &&
    userId !== null &&
    (snapshot.loadedFor !== userId || (snapshot.userId === userId && snapshot.loading))

  return { items, loading, reload }
}
