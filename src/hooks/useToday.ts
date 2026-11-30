import { useMemo, useSyncExternalStore } from "react"
import { format, parseISO } from "date-fns"

/**
 * "What day is it?" that stays correct for tabs left open past midnight and
 * PWAs resumed the next morning.
 *
 *   const today = useToday()      // Date at 00:00 local time of the current day
 *   const key = useTodayKey()     // "yyyy-MM-dd" (local), same value the app uses for check-ins
 *
 * Both are stable between renders and only change (triggering a re-render)
 * when the local calendar day actually changes. The day is re-checked
 *   - by a timer aimed at the next local midnight (capped, so a sleeping or
 *     throttled device, clock changes and DST are corrected within minutes),
 *   - when the tab becomes visible again, and
 *   - when the window regains focus.
 * All subscribers share one timer and one set of listeners.
 *
 * `today` is the START of the day. If a component also needs the time of day
 * (greetings, "what's left today"), read `new Date()` for that.
 */

/** Longest we sleep before re-reading the clock (covers drift, suspend, DST). */
const MAX_WAIT_MS = 15 * 60 * 1000
/** Fire just after midnight so the new day key is guaranteed. */
const MIDNIGHT_BUFFER_MS = 500

export const localDateKey = (date: Date = new Date()) =>
  format(date, "yyyy-MM-dd")

/** Milliseconds from `now` to the next local midnight (23h/25h on DST days). */
export const msUntilNextMidnight = (now: Date = new Date()) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() -
  now.getTime()

const listeners = new Set<() => void>()
let lastKey = ""
let timer: ReturnType<typeof setTimeout> | undefined

/** Cheap check: only notifies when the local date key really changed. */
function check() {
  const key = localDateKey()
  if (key === lastKey) return
  lastKey = key
  listeners.forEach((listener) => listener())
}

function schedule() {
  clearTimeout(timer)
  const wait = Math.min(msUntilNextMidnight() + MIDNIGHT_BUFFER_MS, MAX_WAIT_MS)
  timer = setTimeout(() => {
    check()
    schedule() // recompute from the clock every time; never trust a long timer
  }, wait)
}

const onVisibility = () => {
  if (document.visibilityState === "visible") {
    check()
    schedule()
  }
}
const onFocus = () => {
  check()
  schedule()
}

export function subscribeToday(listener: () => void) {
  if (listeners.size === 0) {
    lastKey = localDateKey()
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("focus", onFocus)
    schedule()
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("focus", onFocus)
      clearTimeout(timer)
      timer = undefined
    }
  }
}

/** Local date key for today, e.g. "2026-03-09". Re-renders when the day changes. */
export function useTodayKey(): string {
  return useSyncExternalStore(subscribeToday, localDateKey)
}

/** Start of the current local day as a stable Date. Re-renders when the day changes. */
export function useToday(): Date {
  const key = useTodayKey()
  return useMemo(() => parseISO(key), [key])
}
