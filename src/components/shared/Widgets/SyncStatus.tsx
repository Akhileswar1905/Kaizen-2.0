import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { CloudCheck, CloudOff, RefreshCw, TriangleAlert, WifiOff, X } from "lucide-react"
import {
  SAVE_ERROR_EVENT,
  getSyncState,
  subscribeSyncState,
} from "@/lib/offlineQueue"

const TOAST_MS = 6000
const SYNCED_MS = 2500
const MAX_TOASTS = 3

interface ErrorToast {
  id: number
  message: string
}

/**
 * Offline / sync indicator plus save-failure toasts.
 * Mount once, inside the app shell. Bottom-left so it stays clear of the
 * centered dock and the bottom-right Brain button / notification toasts; on
 * small screens it sits just above the dock instead of behind it.
 */
export function SyncStatus() {
  const { online, pending, syncing, drainedAt } = useSyncExternalStore(
    subscribeSyncState,
    getSyncState
  )

  // "All changes synced" flash: shown for each new drain until its timer fires.
  const [dismissedDrain, setDismissedDrain] = useState(0)
  useEffect(() => {
    if (!drainedAt) return
    const timer = window.setTimeout(() => setDismissedDrain(drainedAt), SYNCED_MS)
    return () => window.clearTimeout(timer)
  }, [drainedAt])
  const showSynced =
    drainedAt > 0 && dismissedDrain !== drainedAt && pending === 0 && online

  // Save-error toasts.
  const [toasts, setToasts] = useState<ErrorToast[]>([])
  const timers = useRef(new Map<number, number>())
  const nextId = useRef(0)

  const dismiss = (id: number) => {
    const timer = timers.current.get(id)
    if (timer !== undefined) window.clearTimeout(timer)
    timers.current.delete(id)
    setToasts((list) => list.filter((t) => t.id !== id))
  }

  useEffect(() => {
    const activeTimers = timers.current
    const onError = (event: Event) => {
      const detail: unknown = (event as CustomEvent<unknown>).detail
      const message =
        typeof detail === "object" &&
        detail !== null &&
        "message" in detail &&
        typeof detail.message === "string"
          ? detail.message
          : "A change couldn't be saved."
      const id = nextId.current++
      setToasts((list) => {
        const next = [...list, { id, message }]
        // Over the cap: forget the oldest (its timer is cleaned up below).
        return next.slice(-MAX_TOASTS)
      })
      activeTimers.set(
        id,
        window.setTimeout(() => {
          activeTimers.delete(id)
          setToasts((list) => list.filter((t) => t.id !== id))
        }, TOAST_MS)
      )
    }
    window.addEventListener(SAVE_ERROR_EVENT, onError)
    return () => {
      window.removeEventListener(SAVE_ERROR_EVENT, onError)
      activeTimers.forEach((timer) => window.clearTimeout(timer))
      activeTimers.clear()
    }
  }, [])

  let pill: { icon: ReactNode; text: string; tone: string } | null = null
  if (pending > 0) {
    pill = {
      icon: syncing ? (
        <RefreshCw className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
      ) : (
        <CloudOff className="h-3.5 w-3.5" />
      ),
      text: `${pending} ${pending === 1 ? "change" : "changes"} waiting to sync${syncing ? " · Syncing…" : ""}`,
      tone: "text-amber-600 dark:text-amber-400",
    }
  } else if (!online) {
    pill = {
      icon: <WifiOff className="h-3.5 w-3.5" />,
      text: "Offline",
      tone: "text-amber-600 dark:text-amber-400",
    }
  } else if (showSynced) {
    pill = {
      icon: <CloudCheck className="h-3.5 w-3.5" />,
      text: "All changes synced",
      tone: "text-emerald-600 dark:text-emerald-400",
    }
  }

  return (
    <div className="pointer-events-none fixed bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.75rem)] left-3 z-[60] flex max-w-[calc(100vw-1.5rem)] flex-col items-start gap-2 sm:bottom-28 lg:bottom-6 lg:left-6">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="alert"
          className="pointer-events-auto flex w-full max-w-sm animate-in items-start gap-2.5 rounded-2xl border border-border/70 bg-card/95 p-3 shadow-xl backdrop-blur-xl duration-300 fade-in slide-in-from-bottom-2"
        >
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <TriangleAlert className="h-3.5 w-3.5" />
          </span>
          <p className="min-w-0 flex-1 text-xs leading-snug font-semibold">
            {toast.message}
          </p>
          <button
            type="button"
            onClick={() => dismiss(toast.id)}
            className="rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      {/* Always mounted so screen readers pick up the text changes. */}
      <div aria-live="polite" role="status">
        {pill && (
          <div
            className={`pointer-events-auto inline-flex animate-in items-center gap-1.5 rounded-full border border-border/70 bg-card/95 px-3 py-1.5 text-xs font-bold shadow-lg backdrop-blur-xl duration-200 fade-in ${pill.tone}`}
          >
            {pill.icon}
            <span className="text-foreground">{pill.text}</span>
          </div>
        )}
      </div>
    </div>
  )
}
