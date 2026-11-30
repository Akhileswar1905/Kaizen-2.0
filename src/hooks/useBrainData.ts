import { useCallback, useEffect, useMemo, useState } from "react"
import { addDays, format, subDays } from "date-fns"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/contexts/AuthContext"
import { useWorkspace } from "@/contexts/WorkspaceContext"
import { EMPTY_BRAIN_DATA, type BrainData } from "@/lib/brain/types"

type Rows = Record<string, unknown>[]

/**
 * Loads a bounded slice of every area the Second Brain draws. Each query is
 * independent: if one table is missing or fails, the rest still render and the
 * failed areas are reported so the view can say so.
 */
export function useBrainData() {
  const { user } = useAuth()
  const { customPages } = useWorkspace()
  const userId = user?.id
  const [data, setData] = useState<BrainData>(EMPTY_BRAIN_DATA)
  const [failed, setFailed] = useState<string[]>([])
  const [version, setVersion] = useState(0)
  // Loading is derived (not set inside the effect): we are loading until the
  // fetch for the current user + reload counter has finished.
  const requestKey = `${userId ?? ""}:${version}`
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const loading = loadedKey !== requestKey

  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    if (!userId) return
    let active = true
    const ymd = (d: Date) => format(d, "yyyy-MM-dd")
    const now = new Date()

    const run = async () => {
      const queries: Record<
        string,
        PromiseLike<{ data: Rows | null; error: unknown }>
      > = {
        habits: supabase
          .from("habits")
          .select("id, title, is_archived")
          .eq("user_id", userId),
        habitLogs: supabase
          .from("habit_logs")
          .select("habit_id, log_date, is_completed")
          .eq("user_id", userId)
          .gte("log_date", ymd(subDays(now, 35))),
        todos: supabase
          .from("daily_todos")
          .select("id, title, completed, date")
          .eq("user_id", userId)
          .gte("date", ymd(subDays(now, 14)))
          .lte("date", ymd(addDays(now, 14)))
          .limit(400),
        notes: supabase
          .from("notes")
          .select("id, title, content, tag, folder_id, created_at")
          .order("created_at", { ascending: false })
          .limit(150),
        folders: supabase.from("note_folders").select("id, name"),
        projects: supabase
          .from("projects")
          .select("id, name, status, due_date, custom_page_id")
          .eq("user_id", userId),
        projectTasks: supabase
          .from("project_tasks")
          .select("id, project_id, title, status, due_date")
          .eq("user_id", userId)
          .limit(400),
        expenses: supabase
          .from("expenses")
          .select("id, title, amount, category, type, date")
          .gte("date", ymd(subDays(now, 90)))
          .limit(1000),
        learningItems: supabase
          .from("learning_checklist_items")
          .select("id, category, title, is_completed")
          .eq("user_id", userId)
          .limit(500),
        journals: supabase
          .from("journals")
          .select("entry_date, content")
          .eq("user_id", userId)
          .order("entry_date", { ascending: false })
          .limit(30),
        blocks: supabase
          .from("time_blocks")
          .select("id, title, block_date, category")
          .eq("user_id", userId)
          .gte("block_date", ymd(subDays(now, 7)))
          .lte("block_date", ymd(addDays(now, 14)))
          .limit(200),
      }

      const keys = Object.keys(queries)
      const settled = await Promise.allSettled(keys.map((key) => queries[key]))
      if (!active) return

      const next: Record<string, Rows> = {}
      const errors: string[] = []
      settled.forEach((result, i) => {
        const ok = result.status === "fulfilled" && !result.value.error
        next[keys[i]] = ok ? ((result.value.data as Rows | null) ?? []) : []
        if (!ok) errors.push(keys[i])
      })

      setData({
        ...EMPTY_BRAIN_DATA,
        ...(next as unknown as Partial<BrainData>),
      })
      setFailed(errors)
      setLoadedKey(`${userId}:${version}`)
    }

    void run()
    return () => {
      active = false
    }
  }, [userId, version])

  // Custom pages are already loaded by the workspace; no extra query needed.
  const withPages = useMemo<BrainData>(
    () => ({
      ...data,
      pages: customPages.map((p) => ({
        id: p.id,
        title: p.title,
        kind: p.kind,
      })),
    }),
    [data, customPages]
  )

  return { data: withPages, loading, failed, reload }
}
