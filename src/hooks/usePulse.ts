import { useCallback, useEffect, useMemo, useState } from "react"
import { addDays, format, subDays, subMonths, subYears } from "date-fns"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/contexts/AuthContext"
import { useWorkspace } from "@/contexts/WorkspaceContext"
import { useTodayKey } from "@/hooks/useToday"
import { computePulse, type PulseInput } from "@/lib/brain/pulse"

type ServerData = Pick<
  PulseInput,
  "projects" | "projectTasks" | "journals" | "notes"
>

const EMPTY: ServerData = {
  projects: [],
  projectTasks: [],
  journals: [],
  notes: [],
}

/** How often the time of day is re-read so "streak at risk" can appear in the afternoon (no network). */
const CLOCK_TICK_MS = 10 * 60 * 1000

const ymd = (date: Date) => format(date, "yyyy-MM-dd")

type Source = {
  habits: PulseInput["habits"]
  logs: PulseInput["logs"]
  todos: PulseInput["todos"]
}

/**
 * Daily Pulse data. Habits, check-ins and todos come from the dashboard (it
 * already has them, live); this loads only what the rules still need:
 * open projects, their overdue tasks, and journal entries/notes from exactly
 * a year, a month and a week ago. One fetch per mount, per midnight rollover
 * and per manual refresh; nothing is fetched while disabled or signed out.
 * Each query settles on its own: one failing table keeps its last result and
 * never breaks the others (offline just shows what we last knew).
 */
export function usePulse(source: Source, enabled: boolean) {
  const { habits, logs, todos } = source
  const { user } = useAuth()
  const { customPages } = useWorkspace()
  const userId = user?.id
  const todayKey = useTodayKey()
  const [version, setVersion] = useState(0)
  const [data, setData] = useState<ServerData>(EMPTY)
  const [now, setNow] = useState(() => new Date())
  // Loading is derived: we are loading until a fetch for the current
  // user + day + refresh counter has finished.
  const requestKey = `${userId ?? ""}:${todayKey}:${version}`
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [everLoaded, setEverLoaded] = useState(false)
  const active = enabled && Boolean(userId)

  const refresh = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    if (!active || !userId) return
    let alive = true
    const key = `${userId}:${todayKey}:${version}`

    const run = async () => {
      const day = new Date(`${todayKey}T12:00:00`)
      const spans = [subYears(day, 1), subMonths(day, 1), subDays(day, 7)]
      const slack = (center: Date) => ({
        from: ymd(subDays(center, 1)),
        to: ymd(addDays(center, 2)),
      })

      const projects = supabase
        .from("projects")
        .select("id, name, status, custom_page_id")
        .eq("user_id", userId)
        .neq("status", "completed")
      const projectTasks = supabase
        .from("project_tasks")
        .select("id, project_id, status, due_date")
        .eq("user_id", userId)
        .neq("status", "done")
        .lt("due_date", todayKey)
        .limit(300)
      const journals = supabase
        .from("journals")
        .select("entry_date, content")
        .eq("user_id", userId)
        .in("entry_date", spans.map(ymd))
      // Notes carry timestamps, so each span gets a day of slack either side
      // (the rules then pick the exact local day).
      const notes = spans.map((span) => {
        const { from, to } = slack(span)
        return supabase
          .from("notes")
          .select("id, title, content, created_at")
          .eq("user_id", userId)
          .gte("created_at", from)
          .lt("created_at", to)
          .limit(20)
      })

      const all: PromiseLike<{ data: unknown; error: unknown }>[] = [
        projects,
        projectTasks,
        journals,
        ...notes,
      ]
      const settled = await Promise.allSettled(all)
      if (!alive) return

      const rows = <T>(
        result: PromiseSettledResult<{ data: unknown; error: unknown }>
      ): T[] | null =>
        result.status === "fulfilled" &&
        !result.value.error &&
        Array.isArray(result.value.data)
          ? (result.value.data as T[])
          : null

      const noteRows = settled
        .slice(3)
        .map((r) => rows<ServerData["notes"][number]>(r))
      setData((prev) => ({
        projects: rows<ServerData["projects"][number]>(settled[0]) ?? prev.projects,
        projectTasks:
          rows<ServerData["projectTasks"][number]>(settled[1]) ?? prev.projectTasks,
        journals: rows<ServerData["journals"][number]>(settled[2]) ?? prev.journals,
        notes: noteRows.every((r) => r === null)
          ? prev.notes
          : noteRows.flatMap((r) => r ?? []),
      }))
      setNow(new Date())
      setLoadedKey(key)
      setEverLoaded(true)
    }

    void run()
    return () => {
      alive = false
    }
  }, [active, userId, todayKey, version])

  // Re-read the time of day now and then (cheap; no requests).
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(new Date()), CLOCK_TICK_MS)
    return () => clearInterval(timer)
  }, [active])

  const pages = useMemo(
    () =>
      customPages.map((page) => ({
        id: page.id,
        title: page.title,
        kind: page.kind,
        updated_at: page.updated_at,
        content: page.content,
      })),
    [customPages]
  )

  const insights = useMemo(
    () =>
      active && everLoaded
        ? computePulse({ habits, logs, todos, ...data, pages }, now)
        : [],
    [active, everLoaded, habits, logs, todos, data, pages, now]
  )

  return {
    insights,
    /** True until the first fetch has finished (show a skeleton). */
    loading: active && !everLoaded,
    /** True while a refresh is in flight and old insights are still shown. */
    refreshing: active && everLoaded && loadedKey !== requestKey,
    refresh,
    /** The date the insights were computed for (includes the time of day). */
    now,
  }
}
