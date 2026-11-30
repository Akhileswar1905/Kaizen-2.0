import { supabase } from "@/lib/supabase"

/**
 * Everything the app stores for a person, as plain JSON they can keep.
 *
 * Tables are read one by one so a missing table or a permission problem on
 * one of them never blocks the rest: it lands in `errors` instead. Auth
 * tokens and password hashes are never part of the export.
 */

export const EXPORT_APP_VERSION = "2.0"

const PAGE_SIZE = 1000
/** Safety valve so a runaway table can never loop forever (200 x 1000 rows). */
const MAX_PAGES = 200

type OwnerColumn = "user_id" | "owner_id"

/**
 * Tables that belong to a person. Reference tables shared by everybody
 * (such as `dsa_problems`) are left out on purpose.
 */
export const EXPORT_TABLES: ReadonlyArray<{ table: string; column: OwnerColumn }> = [
  { table: "habits", column: "user_id" },
  { table: "habit_logs", column: "user_id" },
  { table: "journals", column: "user_id" },
  { table: "notes", column: "user_id" },
  { table: "note_folders", column: "user_id" },
  { table: "note_categories", column: "user_id" },
  { table: "expenses", column: "user_id" },
  { table: "expense_limits", column: "user_id" },
  { table: "daily_todos", column: "user_id" },
  { table: "time_blocks", column: "user_id" },
  { table: "time_audit_entries", column: "user_id" },
  { table: "time_audit_days", column: "user_id" },
  { table: "projects", column: "user_id" },
  { table: "project_tasks", column: "user_id" },
  { table: "custom_pages", column: "user_id" },
  { table: "workspace_settings", column: "user_id" },
  { table: "learning_checklist_items", column: "user_id" },
  { table: "learning_checklist_subtasks", column: "user_id" },
  { table: "weekly_reviews", column: "user_id" },
  { table: "dsa_completions", column: "user_id" },
  { table: "varsity_progress", column: "user_id" },
  { table: "system_design_progress", column: "user_id" },
  { table: "calisthenics_logs", column: "user_id" },
  { table: "player_stats", column: "user_id" },
  { table: "pomodoro_settings", column: "user_id" },
  { table: "reminders", column: "user_id" },
  { table: "user_plans", column: "user_id" },
  { table: "circle_members", column: "user_id" },
  // Circles are keyed by their owner rather than a user_id column.
  { table: "circles", column: "owner_id" },
]

export interface ExportError {
  table: string
  message: string
  code: string | null
}

export interface ExportResult {
  exportedAt: string
  appVersion: string
  user: { id: string; email: string | null }
  tables: Record<string, unknown[]>
  errors: ExportError[]
}

export type ExportProgress = (done: number, total: number, table: string) => void

interface QueryFailure {
  message: string
  code: string | null
}

type Page = { rows: unknown[]; failure: null } | { rows: null; failure: QueryFailure }

async function fetchPage(
  table: string,
  column: OwnerColumn,
  userId: string,
  from: number,
  ordered: boolean
): Promise<Page> {
  const base = supabase.from(table).select("*").eq(column, userId)
  const { data, error } = await (ordered ? base.order("id") : base).range(
    from,
    from + PAGE_SIZE - 1
  )
  if (error) return { rows: null, failure: { message: error.message, code: error.code ?? null } }
  return { rows: (data ?? []) as unknown[], failure: null }
}

async function fetchTable(
  table: string,
  column: OwnerColumn,
  userId: string
): Promise<{ rows: unknown[]; failure: QueryFailure | null }> {
  const rows: unknown[] = []
  // A stable order keeps the 1000-row pages from overlapping. A few tables
  // have no "id" column (their key is user_id), so fall back to unordered.
  let ordered = true
  for (let page = 0; page < MAX_PAGES; page++) {
    let result = await fetchPage(table, column, userId, rows.length, ordered)
    if (result.failure?.code === "42703" && ordered) {
      ordered = false
      result = await fetchPage(table, column, userId, rows.length, ordered)
    }
    if (result.failure) return { rows, failure: result.failure }
    rows.push(...result.rows)
    if (result.rows.length < PAGE_SIZE) return { rows, failure: null }
  }
  return {
    rows,
    failure: { message: `Stopped after ${rows.length} rows (limit reached).`, code: null },
  }
}

export async function exportMyData(
  userId: string,
  onProgress?: ExportProgress
): Promise<ExportResult> {
  const { data: sessionData } = await supabase.auth.getSession()
  const sessionUser = sessionData.session?.user
  const email = sessionUser && sessionUser.id === userId ? (sessionUser.email ?? null) : null

  const tables: Record<string, unknown[]> = {}
  const errors: ExportError[] = []
  const total = EXPORT_TABLES.length

  for (let index = 0; index < total; index++) {
    const { table, column } = EXPORT_TABLES[index]
    onProgress?.(index, total, table)
    try {
      const { rows, failure } = await fetchTable(table, column, userId)
      tables[table] = rows
      if (failure) errors.push({ table, ...failure })
    } catch (cause: unknown) {
      errors.push({
        table,
        message: cause instanceof Error ? cause.message : "Could not read this table.",
        code: null,
      })
    }
  }
  onProgress?.(total, total, "")

  return {
    exportedAt: new Date().toISOString(),
    appVersion: EXPORT_APP_VERSION,
    user: { id: userId, email },
    tables,
    errors,
  }
}

/** Saves `data` as a pretty-printed .json file through the browser. */
export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.rel = "noopener"
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Give the browser a moment to start the download before releasing the blob.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
