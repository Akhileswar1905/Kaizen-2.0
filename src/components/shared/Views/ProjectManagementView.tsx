import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { differenceInCalendarDays, format, parseISO } from "date-fns"
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock3,
  FolderKanban,
  ListChecks,
  Pencil,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  X,
  Zap,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useAuth } from "@/contexts/AuthContext"
import { supabase } from "@/lib/supabase"
import { cn } from "@/lib/utils"
import { useTodayKey } from "@/hooks/useToday"
import { RelatedStrip } from "@/components/shared/Brain/RelatedStrip"
import {
  BRAIN_OPEN_EVENT,
  consumePendingOpen,
  type BrainOpenTarget,
} from "@/lib/brain/items"

type ProjectStatus = "planning" | "active" | "on_hold" | "completed"
type ProjectPriority = "low" | "medium" | "high"
type TaskStatus = "todo" | "in_progress" | "done"
type Project = {
  id: string
  user_id: string
  name: string
  description: string
  status: ProjectStatus
  priority: ProjectPriority
  color: string
  start_date: string | null
  due_date: string | null
  created_at: string
  updated_at: string
}
type ProjectTask = {
  id: string
  project_id: string
  user_id: string
  title: string
  description: string
  status: TaskStatus
  priority: ProjectPriority
  due_date: string | null
  sort_order: number
  created_at: string
  updated_at: string
}
type ProjectForm = {
  name: string
  description: string
  status: ProjectStatus
  priority: ProjectPriority
  color: string
  start_date: string
  due_date: string
}
type SortKey = "recent" | "due" | "progress" | "name"

/** The project a search / related-items click asked for (a task opens its project), if it is on this page. */
function consumeProjectRequest(
  projects: Project[],
  tasks: ProjectTask[]
): string | null {
  let projectId = consumePendingOpen("project")
  if (!projectId) {
    const taskId = consumePendingOpen("task")
    projectId = taskId
      ? (tasks.find((task) => task.id === taskId)?.project_id ?? null)
      : null
  }
  return projectId && projects.some((project) => project.id === projectId)
    ? projectId
    : null
}

const DEFAULT_COLOR = "#64748b"
// A function, not a constant: the default start date must be the day it is opened.
const emptyForm = (): ProjectForm => ({
  name: "",
  description: "",
  status: "active",
  priority: "medium",
  color: "#6366f1",
  start_date: format(new Date(), "yyyy-MM-dd"),
  due_date: "",
})
const PROJECT_STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: "planning", label: "Planning" },
  { value: "active", label: "Active" },
  { value: "on_hold", label: "On hold" },
  { value: "completed", label: "Completed" },
]
const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
]
const PRIORITIES: { value: ProjectPriority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
]

/** Colour and pill styling per project status (chart colour + Tailwind pill). */
const STATUS_STYLE: Record<ProjectStatus, { color: string; pill: string }> = {
  planning: {
    color: "#38bdf8",
    pill: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  active: {
    color: "#6366f1",
    pill: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  },
  on_hold: {
    color: "#f59e0b",
    pill: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  completed: {
    color: "#10b981",
    pill: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
}
const PRIORITY_STYLE: Record<ProjectPriority, { pill: string; dot: string }> = {
  low: { pill: "bg-muted text-muted-foreground", dot: "bg-slate-400" },
  medium: {
    pill: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  high: {
    pill: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
    dot: "bg-rose-500",
  },
}
const COLUMN_STYLE: Record<TaskStatus, { dot: string; bar: string }> = {
  todo: { dot: "bg-slate-400", bar: "#94a3b8" },
  in_progress: { dot: "bg-sky-500", bar: "#0ea5e9" },
  done: { dot: "bg-emerald-500", bar: "#10b981" },
}
const SWATCHES = [
  "#6366f1",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#f43f5e",
  "#ec4899",
  "#8b5cf6",
  "#64748b",
]

const statusLabel = (status: ProjectStatus) =>
  PROJECT_STATUSES.find((item) => item.value === status)?.label ?? status
const safeColor = (value: string | null | undefined) =>
  value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : DEFAULT_COLOR
/** `#rrggbb` + alpha (0-1) as an 8-digit hex colour. */
const withAlpha = (hex: string, alpha: number) =>
  hex +
  Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")
const taskStatusIcon = (status: TaskStatus) => {
  if (status === "done") return CheckCircle2
  if (status === "in_progress") return Clock3
  return Circle
}
const prettyDate = (value: string | null) => {
  if (!value) return "No deadline"
  try {
    return format(parseISO(value), "MMM d, yyyy")
  } catch {
    return value
  }
}
const shortDate = (value: string) => {
  try {
    return format(parseISO(value), "MMM d")
  } catch {
    return value
  }
}

type DueTone = "overdue" | "today" | "soon" | "normal" | "none" | "done"
/** How urgent a due date is, as a label and a tone for colouring. */
function dueInfo(
  due: string | null,
  finished: boolean
): { label: string; tone: DueTone } {
  if (!due) return { label: "No deadline", tone: "none" }
  if (finished) return { label: shortDate(due), tone: "done" }
  const days = differenceInCalendarDays(parseISO(due), new Date())
  if (days < 0) return { label: `${-days}d overdue`, tone: "overdue" }
  if (days === 0) return { label: "Due today", tone: "today" }
  if (days <= 3) return { label: `${days}d left`, tone: "soon" }
  return { label: shortDate(due), tone: "normal" }
}
const DUE_CLASS: Record<DueTone, string> = {
  overdue: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  today: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  soon: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  normal: "bg-muted text-muted-foreground",
  none: "bg-muted text-muted-foreground",
  done: "bg-muted text-muted-foreground",
}

function DueChip({
  due,
  finished = false,
  className,
}: {
  due: string | null
  finished?: boolean
  className?: string
}) {
  const info = dueInfo(due, finished)
  const urgent = info.tone === "overdue"
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
        DUE_CLASS[info.tone],
        className
      )}
    >
      {urgent ? (
        <AlertTriangle className="h-3 w-3" aria-hidden />
      ) : (
        <CalendarDays className="h-3 w-3" aria-hidden />
      )}
      {info.label}
    </span>
  )
}

/** A stacked bar: done / in progress / to do. */
function SegmentedBar({
  done,
  inProgress,
  todo,
  color,
  className,
}: {
  done: number
  inProgress: number
  todo: number
  color: string
  className?: string
}) {
  const total = done + inProgress + todo
  const pct = (n: number) => (total ? (n / total) * 100 : 0)
  return (
    <div
      className={cn(
        "flex h-2 overflow-hidden rounded-full bg-muted",
        className
      )}
      role="img"
      aria-label={`${done} done, ${inProgress} in progress, ${todo} to do`}
    >
      <div
        className="h-full transition-all"
        style={{ width: pct(done) + "%", backgroundColor: color }}
      />
      <div
        className="h-full transition-all"
        style={{
          width: pct(inProgress) + "%",
          backgroundColor: withAlpha(color, 0.45),
        }}
      />
    </div>
  )
}

/** A circular progress ring. */
function ProgressRing({
  value,
  color,
  size = 76,
}: {
  value: number
  color: string
  size?: number
}) {
  const r = 30
  const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90" aria-hidden>
        <circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          strokeWidth="7"
          className="stroke-muted"
        />
        <circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          stroke={color}
          strokeDasharray={`${(value / 100) * c} ${c}`}
          className="transition-all duration-700"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-base font-bold tabular-nums">
        {value}%
      </span>
    </div>
  )
}

function StatTile({
  icon,
  label,
  value,
  hint,
  tone = "default",
}: {
  icon: ReactNode
  label: string
  value: ReactNode
  hint?: string
  tone?: "default" | "good" | "warn" | "info"
}) {
  const toneClass = {
    default: "bg-primary/10 text-primary",
    good: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    warn: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
    info: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  }[tone]
  return (
    <div className="flex items-center gap-3.5 rounded-2xl border border-border/60 bg-card/80 p-4 shadow-sm">
      <span
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
          toneClass
        )}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="text-2xl leading-tight font-bold tabular-nums">{value}</p>
        {hint && (
          <p className="truncate text-[11px] text-muted-foreground">{hint}</p>
        )}
      </div>
    </div>
  )
}

function Card({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title: string
  subtitle?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-border/60 bg-card/80 p-4 shadow-sm sm:p-5",
        className
      )}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold">{title}</h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

function ProjectDialog({
  open,
  initial,
  saving,
  onClose,
  onSave,
}: {
  open: boolean
  initial: ProjectForm
  saving: boolean
  onClose: () => void
  onSave: (form: ProjectForm) => void
}) {
  const [form, setForm] = useState(initial)
  // Re-seed the form whenever the dialog opens or its initial values change.
  const [seed, setSeed] = useState({ open, initial })
  if (seed.open !== open || seed.initial !== initial) {
    setSeed({ open, initial })
    if (open) setForm(initial)
  }
  if (!open) return null
  const update = (key: keyof ProjectForm, value: string) =>
    setForm((current) => ({ ...current, [key]: value }))
  const color = safeColor(form.color)
  const field =
    "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-background/70 p-3 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onSave(form)
        }}
        className="max-h-[90vh] w-full max-w-xl space-y-5 overflow-y-auto rounded-2xl border border-border/70 bg-card p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span
              className="flex h-11 w-11 items-center justify-center rounded-xl text-base font-bold"
              style={{ color, backgroundColor: withAlpha(color, 0.14) }}
            >
              {(form.name.trim()[0] ?? "P").toUpperCase()}
            </span>
            <div>
              <h2 className="text-lg font-bold">
                {initial.name ? "Edit project" : "New project"}
              </h2>
              <p className="text-sm text-muted-foreground">
                Give this project a name and a clear direction.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold">Project name</label>
          <Input
            autoFocus
            required
            maxLength={90}
            placeholder="e.g. Portfolio redesign"
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold">Description</label>
          <Textarea
            rows={3}
            placeholder="What are you trying to accomplish?"
            value={form.description}
            onChange={(e) => update("description", e.target.value)}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="text-sm font-semibold">Status</label>
            <select
              className={field}
              value={form.status}
              onChange={(e) => update("status", e.target.value)}
            >
              {PROJECT_STATUSES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-semibold">Priority</label>
            <select
              className={field}
              value={form.priority}
              onChange={(e) => update("priority", e.target.value)}
            >
              {PRIORITIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-semibold">Start date</label>
            <Input
              type="date"
              value={form.start_date}
              onChange={(e) => update("start_date", e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-semibold">Target date</label>
            <Input
              type="date"
              value={form.due_date}
              onChange={(e) => update("due_date", e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold">Project colour</label>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-muted/20 p-3">
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Colour presets"
            >
              {SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Use ${swatch}`}
                  aria-pressed={color.toLowerCase() === swatch}
                  onClick={() => update("color", swatch)}
                  className={cn(
                    "h-7 w-7 rounded-full ring-offset-2 ring-offset-card transition-transform hover:scale-110",
                    color.toLowerCase() === swatch &&
                      "ring-2 ring-foreground/70"
                  )}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
            <label
              className="relative ml-auto flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-border shadow-sm"
              style={{ backgroundColor: color }}
            >
              <input
                type="color"
                aria-label="Choose a custom colour"
                value={color}
                onChange={(event) => update("color", event.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
              <span className="pointer-events-none text-[10px] font-bold text-white drop-shadow">
                Aa
              </span>
            </label>
            <Input
              value={form.color}
              maxLength={7}
              placeholder="#6366f1"
              aria-label="HEX colour"
              onChange={(event) => update("color", event.target.value)}
              className="h-9 w-28 font-mono uppercase"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || !form.name.trim()}>
            {saving ? "Saving…" : "Save project"}
          </Button>
        </div>
      </form>
    </div>
  )
}

export function ProjectManagementView({
  customPageId,
  readOnly = false,
}: {
  customPageId: string
  readOnly?: boolean
}) {
  const { user } = useAuth()
  const [projects, setProjects] = useState<Project[]>([])
  const [tasks, setTasks] = useState<ProjectTask[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null
  )
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [form, setForm] = useState<ProjectForm>(emptyForm)
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<"all" | ProjectStatus>("all")
  const [sort, setSort] = useState<SortKey>("recent")
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    title: string
    description: string
    action: () => Promise<void>
  } | null>(null)
  const [newTaskTitle, setNewTaskTitle] = useState("")
  const [newTaskDescription, setNewTaskDescription] = useState("")
  const [newTaskPriority, setNewTaskPriority] =
    useState<ProjectPriority>("medium")
  const [newTaskDueDate, setNewTaskDueDate] = useState("")
  const [taskDialogOpen, setTaskDialogOpen] = useState(false)
  const [activeTrendPoint, setActiveTrendPoint] = useState<{
    x: number
    y: number
    label: string
    count: number
  } | null>(null)
  const [editingTask, setEditingTask] = useState<ProjectTask | null>(null)
  const [taskView, setTaskView] = useState<"board" | "table">("board")
  const [dragOver, setDragOver] = useState<TaskStatus | null>(null)

  const userId = user?.id

  // Reset the load state during render whenever the user or page changes, so the
  // effect below only has to fetch.
  const loadKey = `${userId ?? ""}|${customPageId}`
  const [appliedLoadKey, setAppliedLoadKey] = useState<string | null>(null)
  if (loadKey !== appliedLoadKey) {
    setAppliedLoadKey(loadKey)
    if (!userId) {
      setProjects([])
      setTasks([])
      setLoading(false)
    } else {
      setLoading(true)
      setError(null)
    }
  }

  useEffect(() => {
    if (!userId) return
    const loadData = async () => {
      const [projectResult, taskResult] = await Promise.all([
        supabase
          .from("projects")
          .select("*")
          .eq("user_id", userId)
          .eq("custom_page_id", customPageId)
          .order("updated_at", { ascending: false }),
        supabase
          .from("project_tasks")
          .select("*")
          .eq("user_id", userId)
          .order("sort_order")
          .order("created_at"),
      ])
      if (projectResult.error || taskResult.error) {
        const message =
          projectResult.error?.message ??
          taskResult.error?.message ??
          "Unable to load projects."
        setError(
          message.includes("does not exist")
            ? "Project storage is not set up yet. Run database/project_management.sql in your Supabase SQL Editor, then reload this page."
            : message
        )
      } else {
        setProjects((projectResult.data ?? []) as Project[])
        setTasks((taskResult.data ?? []) as ProjectTask[])
        if (!readOnly) {
          const wanted = consumeProjectRequest(
            (projectResult.data ?? []) as Project[],
            (taskResult.data ?? []) as ProjectTask[]
          )
          if (wanted) setSelectedProjectId(wanted)
        }
      }
      setLoading(false)
    }
    void loadData()
  }, [userId, customPageId, readOnly])

  // "Open this project / task" from search or related items while this page is
  // already showing. Only claims requests for projects it actually has.
  const brainOpenRef = useRef<(target: BrainOpenTarget) => void>(() => {})
  useEffect(() => {
    brainOpenRef.current = (target) => {
      if (readOnly || loading) return // the initial load picks the request up itself
      const projectId =
        target.kind === "project"
          ? target.ref
          : target.kind === "task"
            ? tasks.find((task) => task.id === target.ref)?.project_id
            : undefined
      if (!projectId || !projects.some((project) => project.id === projectId))
        return
      consumePendingOpen(target.kind)
      setSelectedProjectId(projectId)
    }
  })
  useEffect(() => {
    const onOpen = (event: Event) =>
      brainOpenRef.current((event as CustomEvent<BrainOpenTarget>).detail)
    window.addEventListener(BRAIN_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(BRAIN_OPEN_EVENT, onOpen)
  }, [])

  const selectedProject =
    projects.find((project) => project.id === selectedProjectId) ?? null
  const projectTasks = useMemo(
    () => tasks.filter((task) => task.project_id === selectedProjectId),
    [tasks, selectedProjectId]
  )
  const completedTasks = projectTasks.filter(
    (task) => task.status === "done"
  ).length
  const inProgressTasks = projectTasks.filter(
    (task) => task.status === "in_progress"
  ).length
  const progress = projectTasks.length
    ? Math.round((completedTasks / projectTasks.length) * 100)
    : 0
  const today = useTodayKey() // rolls over at local midnight

  const progressOf = useCallback(
    (projectId: string) => {
      const list = tasks.filter((task) => task.project_id === projectId)
      return list.length
        ? list.filter((task) => task.status === "done").length / list.length
        : 0
    },
    [tasks]
  )

  const filteredProjects = useMemo(() => {
    const list = projects.filter((project) => {
      const matchesSearch = (project.name + " " + project.description)
        .toLowerCase()
        .includes(search.toLowerCase())
      return matchesSearch && (filter === "all" || project.status === filter)
    })
    const sorted = [...list]
    if (sort === "name") sorted.sort((a, b) => a.name.localeCompare(b.name))
    else if (sort === "due")
      sorted.sort((a, b) =>
        (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999")
      )
    else if (sort === "progress")
      sorted.sort((a, b) => progressOf(b.id) - progressOf(a.id))
    return sorted
  }, [projects, search, filter, sort, progressOf])

  const openCreate = () => {
    setEditingProject(null)
    setForm(emptyForm())
    setDialogOpen(true)
  }
  const openEdit = (project: Project) => {
    setEditingProject(project)
    setForm({
      name: project.name,
      description: project.description ?? "",
      status: project.status,
      priority: project.priority,
      color: project.color,
      start_date: project.start_date ?? "",
      due_date: project.due_date ?? "",
    })
    setDialogOpen(true)
  }
  const saveProject = async (value: ProjectForm) => {
    if (!user?.id || readOnly) return
    setSaving(true)
    setError(null)
    const payload = {
      custom_page_id: customPageId,
      name: value.name.trim(),
      description: value.description.trim(),
      status: value.status,
      priority: value.priority,
      color: value.color,
      start_date: value.start_date || null,
      due_date: value.due_date || null,
      updated_at: new Date().toISOString(),
    }
    const result = editingProject
      ? await supabase
          .from("projects")
          .update(payload)
          .eq("id", editingProject.id)
          .eq("user_id", user.id)
          .select()
          .single()
      : await supabase
          .from("projects")
          .insert({ ...payload, user_id: user.id })
          .select()
          .single()
    setSaving(false)
    if (result.error) {
      setError(result.error.message)
      return
    }
    const saved = result.data as Project
    setProjects((current) =>
      editingProject
        ? current.map((item) => (item.id === saved.id ? saved : item))
        : [saved, ...current]
    )
    setSelectedProjectId(saved.id)
    setDialogOpen(false)
  }
  const deleteProject = (project: Project) => {
    if (readOnly || !user?.id) return
    setPendingConfirmation({
      title: "Delete project?",
      description: `“${project.name}” and all its project tasks will be permanently deleted.`,
      action: async () => {
        const { error: deleteError } = await supabase
          .from("projects")
          .delete()
          .eq("id", project.id)
          .eq("user_id", user.id)
        if (deleteError) {
          setError(deleteError.message)
          return
        }
        setProjects((current) =>
          current.filter((item) => item.id !== project.id)
        )
        setTasks((current) =>
          current.filter((task) => task.project_id !== project.id)
        )
        setSelectedProjectId(null)
      },
    })
  }
  const addTask = async (event: React.FormEvent) => {
    event.preventDefault()
    if (readOnly || !user?.id || !selectedProject || !newTaskTitle.trim())
      return
    setSaving(true)
    setError(null)
    const { data, error: insertError } = await supabase
      .from("project_tasks")
      .insert({
        project_id: selectedProject.id,
        user_id: user.id,
        title: newTaskTitle.trim(),
        description: newTaskDescription.trim(),
        status: "todo",
        priority: newTaskPriority,
        due_date: newTaskDueDate || null,
        sort_order: projectTasks.length,
      })
      .select()
      .single()
    setSaving(false)
    if (insertError) {
      setError(insertError.message)
      return
    }
    setTasks((current) => [...current, data as ProjectTask])
    setNewTaskTitle("")
    setNewTaskDescription("")
    setNewTaskPriority("medium")
    setNewTaskDueDate("")
    setTaskDialogOpen(false)
  }
  const updateTask = async (
    task: ProjectTask,
    changes: Partial<
      Pick<
        ProjectTask,
        "status" | "priority" | "title" | "description" | "due_date"
      >
    >
  ) => {
    if (readOnly) return
    const { data, error: updateError } = await supabase
      .from("project_tasks")
      .update({ ...changes, updated_at: new Date().toISOString() })
      .eq("id", task.id)
      .eq("user_id", user?.id)
      .select()
      .single()
    if (updateError) {
      setError(updateError.message)
      return
    }
    setTasks((current) =>
      current.map((item) =>
        item.id === task.id ? (data as ProjectTask) : item
      )
    )
  }
  const openEditTask = (task: ProjectTask) => {
    setEditingTask(task)
    setNewTaskTitle(task.title)
    setNewTaskDescription(task.description || "")
    setNewTaskPriority(task.priority)
    setNewTaskDueDate(task.due_date || "")
    setTaskDialogOpen(true)
  }
  const openNewTask = () => {
    setEditingTask(null)
    setNewTaskTitle("")
    setNewTaskDescription("")
    setNewTaskPriority("medium")
    setNewTaskDueDate("")
    setTaskDialogOpen(true)
  }
  const saveTask = async (event: React.FormEvent) => {
    if (!editingTask) return addTask(event)
    event.preventDefault()
    if (readOnly || !newTaskTitle.trim()) return
    setSaving(true)
    setError(null)
    await updateTask(editingTask, {
      title: newTaskTitle.trim(),
      description: newTaskDescription.trim(),
      priority: newTaskPriority,
      due_date: newTaskDueDate || null,
    })
    setSaving(false)
    setEditingTask(null)
    setTaskDialogOpen(false)
    setNewTaskTitle("")
    setNewTaskDescription("")
    setNewTaskPriority("medium")
    setNewTaskDueDate("")
  }
  const deleteTask = (task: ProjectTask) => {
    if (readOnly) return
    setPendingConfirmation({
      title: "Delete task?",
      description: `“${task.title}” will be permanently deleted from this project.`,
      action: async () => {
        const { error: deleteError } = await supabase
          .from("project_tasks")
          .delete()
          .eq("id", task.id)
          .eq("user_id", user?.id)
        if (deleteError) {
          setError(deleteError.message)
          return
        }
        setTasks((current) => current.filter((item) => item.id !== task.id))
      },
    })
  }

  // ---- Portfolio numbers -------------------------------------------------
  const statusCount = (status: ProjectStatus) =>
    projects.filter((project) => project.status === status).length
  const projectStatusCounts = PROJECT_STATUSES.map((status) => ({
    ...status,
    count: statusCount(status.value),
  }))
  const projectStatusTotal = projectStatusCounts.reduce(
    (sum, item) => sum + item.count,
    0
  )
  const projectIds = new Set(projects.map((project) => project.id))
  const workspaceTasks = tasks.filter((task) => projectIds.has(task.project_id))
  const openTasks = workspaceTasks.filter((task) => task.status !== "done")
  const overdueTasks = openTasks.filter(
    (task) => task.due_date && task.due_date < today
  )
  const weekStart = new Date()
  weekStart.setDate(weekStart.getDate() - 6)
  const weekAgo = format(weekStart, "yyyy-MM-dd")
  const doneThisWeek = workspaceTasks.filter(
    (task) =>
      task.status === "done" &&
      task.updated_at &&
      task.updated_at.slice(0, 10) >= weekAgo
  ).length

  const completionTrend = Array.from({ length: 14 }, (_, index) => {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - (13 - index))
    const key = format(date, "yyyy-MM-dd")
    const count = workspaceTasks.filter(
      (task) =>
        task.status === "done" &&
        task.updated_at &&
        format(parseISO(task.updated_at), "yyyy-MM-dd") === key
    ).length
    return { key, label: format(date, "MMM d"), count }
  })
  let runningCompletions = 0
  const cumulativeTrend = completionTrend.map((point) => {
    runningCompletions += point.count
    return { ...point, count: runningCompletions }
  })
  const trendMax = Math.max(1, ...cumulativeTrend.map((point) => point.count))
  const trendPoints = cumulativeTrend.map((point, index) => ({
    ...point,
    x: 24 + (index / (cumulativeTrend.length - 1)) * 432,
    y: 126 - (point.count / trendMax) * 96,
  }))
  const trendLine = trendPoints.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`
    const previous = trendPoints[index - 1]
    const midpoint = (previous.x + point.x) / 2
    return `${path} C ${midpoint} ${previous.y}, ${midpoint} ${point.y}, ${point.x} ${point.y}`
  }, "")
  const trendArea = `${trendLine} L ${trendPoints[trendPoints.length - 1]?.x ?? 456} 132 L ${trendPoints[0]?.x ?? 24} 132 Z`
  const taskColumns: { status: TaskStatus; title: string }[] = [
    { status: "todo", title: "To do" },
    { status: "in_progress", title: "In progress" },
    { status: "done", title: "Done" },
  ]

  const textField =
    "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"

  return (
    <div className="text-foreground">
      {taskDialogOpen && selectedProject && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-background/70 p-3 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setTaskDialogOpen(false)
          }}
        >
          <form
            onSubmit={saveTask}
            className="w-full max-w-lg space-y-5 rounded-2xl border border-border/70 bg-card p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold">
                  {editingTask ? "Edit task" : "Add task"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {editingTask
                    ? "Update this work item."
                    : `Create a work item in ${selectedProject.name}.`}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setTaskDialogOpen(false)}
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold">Task name</label>
              <Input
                autoFocus
                required
                maxLength={120}
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="What needs to get done?"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold">Description</label>
              <Textarea
                rows={3}
                value={newTaskDescription}
                onChange={(e) => setNewTaskDescription(e.target.value)}
                placeholder="Add a little context (optional)"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-semibold">Priority</label>
                <select
                  aria-label="Task priority"
                  className={textField}
                  value={newTaskPriority}
                  onChange={(e) =>
                    setNewTaskPriority(e.target.value as ProjectPriority)
                  }
                >
                  {PRIORITIES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold">Due date</label>
                <Input
                  aria-label="Task due date"
                  type="date"
                  value={newTaskDueDate}
                  onChange={(e) => setNewTaskDueDate(e.target.value)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setTaskDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={readOnly || saving || !newTaskTitle.trim()}
              >
                {saving
                  ? editingTask
                    ? "Saving…"
                    : "Adding…"
                  : editingTask
                    ? "Save changes"
                    : "Create task"}
              </Button>
            </div>
          </form>
        </div>
      )}

      <ProjectDialog
        open={dialogOpen}
        initial={form}
        saving={saving}
        onClose={() => setDialogOpen(false)}
        onSave={(value) => void saveProject(value)}
      />

      {pendingConfirmation && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-background/65 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setPendingConfirmation(null)
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="project-confirm-title"
            className="w-full max-w-sm rounded-2xl border border-border/70 bg-card p-5 shadow-2xl"
          >
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
              <Trash2 className="h-5 w-5" />
            </div>
            <h2 id="project-confirm-title" className="text-base font-semibold">
              {pendingConfirmation.title}
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {pendingConfirmation.description}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setPendingConfirmation(null)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  const action = pendingConfirmation.action
                  setPendingConfirmation(null)
                  void action()
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {selectedProject ? (
        /* ================================ Project detail ================================ */
        (() => {
          const color = safeColor(selectedProject.color)
          const overdueInProject = projectTasks.filter(
            (task) =>
              task.status !== "done" && task.due_date && task.due_date < today
          ).length
          const todoTasks =
            projectTasks.length - completedTasks - inProgressTasks
          const projectDue = dueInfo(
            selectedProject.due_date,
            selectedProject.status === "completed"
          )
          const daysToDeadline = selectedProject.due_date
            ? differenceInCalendarDays(
                parseISO(selectedProject.due_date),
                new Date()
              )
            : null
          const deadlineHint =
            selectedProject.status === "completed"
              ? "Project completed"
              : daysToDeadline === null
                ? "No deadline set"
                : daysToDeadline < 0
                  ? `${-daysToDeadline} days overdue`
                  : daysToDeadline === 0
                    ? "Due today"
                    : `in ${daysToDeadline} day${daysToDeadline === 1 ? "" : "s"}`
          return (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <nav
                  aria-label="Breadcrumb"
                  className="flex min-w-0 items-center gap-2 text-sm"
                >
                  <button
                    onClick={() => setSelectedProjectId(null)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Projects
                  </button>
                  <span className="text-muted-foreground/50">/</span>
                  <span className="truncate font-semibold">
                    {selectedProject.name}
                  </span>
                </nav>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-xl"
                    onClick={() => openEdit(selectedProject)}
                    disabled={readOnly}
                  >
                    <Pencil className="mr-2 h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 rounded-xl text-muted-foreground hover:text-destructive"
                    onClick={() => void deleteProject(selectedProject)}
                    disabled={readOnly}
                    aria-label="Delete project"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {/* Banner */}
              <section
                className="relative overflow-hidden rounded-3xl border border-border/60 p-5 sm:p-7"
                style={{
                  background: `linear-gradient(135deg, ${withAlpha(color, 0.16)} 0%, ${withAlpha(color, 0.04)} 55%, transparent 100%)`,
                }}
              >
                <div
                  className="pointer-events-none absolute -top-16 -right-10 h-56 w-56 rounded-full blur-3xl"
                  style={{ backgroundColor: withAlpha(color, 0.18) }}
                  aria-hidden
                />
                <div className="relative flex flex-wrap items-center justify-between gap-5">
                  <div className="flex min-w-0 flex-1 items-start gap-4">
                    <span
                      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-xl font-bold shadow-sm"
                      style={{ color, backgroundColor: withAlpha(color, 0.18) }}
                    >
                      {selectedProject.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                            STATUS_STYLE[selectedProject.status].pill
                          )}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor:
                                STATUS_STYLE[selectedProject.status].color,
                            }}
                          />
                          {statusLabel(selectedProject.status)}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize",
                            PRIORITY_STYLE[selectedProject.priority].pill
                          )}
                        >
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              PRIORITY_STYLE[selectedProject.priority].dot
                            )}
                          />
                          {selectedProject.priority} priority
                        </span>
                        {selectedProject.due_date && (
                          <DueChip
                            due={selectedProject.due_date}
                            finished={selectedProject.status === "completed"}
                          />
                        )}
                      </div>
                      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                        {selectedProject.name}
                      </h1>
                      <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">
                        {selectedProject.description ||
                          "Organise the work and keep progress moving."}
                      </p>
                    </div>
                  </div>
                  <ProgressRing value={progress} color={color} size={88} />
                </div>
              </section>

              {/* Stats */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatTile
                  icon={<ListChecks className="h-5 w-5" />}
                  label="Total tasks"
                  value={projectTasks.length}
                  hint={`${completedTasks} done · ${projectTasks.length - completedTasks} left`}
                />
                <StatTile
                  icon={<Zap className="h-5 w-5" />}
                  label="In progress"
                  value={inProgressTasks}
                  hint="Being worked on now"
                  tone="info"
                />
                <StatTile
                  icon={<AlertTriangle className="h-5 w-5" />}
                  label="Overdue"
                  value={overdueInProject}
                  hint={overdueInProject ? "Needs attention" : "All on track"}
                  tone={overdueInProject ? "warn" : "good"}
                />
                <StatTile
                  icon={<CalendarDays className="h-5 w-5" />}
                  label="Deadline"
                  value={
                    <span className="text-lg">
                      {selectedProject.due_date
                        ? shortDate(selectedProject.due_date)
                        : "—"}
                    </span>
                  }
                  hint={deadlineHint}
                  tone={projectDue.tone === "overdue" ? "warn" : "default"}
                />
              </div>

              <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
                {/* Work items */}
                <section className="min-w-0">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold">Work items</h2>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Drag cards between columns, or change status from the
                        menu.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex rounded-xl border border-border/60 bg-muted/40 p-1">
                        {(["board", "table"] as const).map((view) => (
                          <button
                            key={view}
                            onClick={() => setTaskView(view)}
                            className={cn(
                              "rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors",
                              taskView === view
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {view}
                          </button>
                        ))}
                      </div>
                      <Button
                        size="sm"
                        className="h-9 rounded-xl"
                        onClick={openNewTask}
                        disabled={readOnly}
                      >
                        <Plus className="mr-1.5 h-4 w-4" />
                        Add task
                      </Button>
                    </div>
                  </div>

                  {taskView === "board" ? (
                    <div className="grid gap-3 lg:grid-cols-3">
                      {taskColumns.map((column) => {
                        const columnTasks = projectTasks.filter(
                          (task) => task.status === column.status
                        )
                        const accent = COLUMN_STYLE[column.status]
                        return (
                          <section
                            key={column.status}
                            onDragOver={(event) => {
                              event.preventDefault()
                              setDragOver(column.status)
                            }}
                            onDragLeave={() =>
                              setDragOver((current) =>
                                current === column.status ? null : current
                              )
                            }
                            onDrop={(event) => {
                              event.preventDefault()
                              setDragOver(null)
                              const taskId =
                                event.dataTransfer.getData("text/plain")
                              const draggedTask = projectTasks.find(
                                (task) => task.id === taskId
                              )
                              if (
                                draggedTask &&
                                draggedTask.status !== column.status
                              )
                                void updateTask(draggedTask, {
                                  status: column.status,
                                })
                            }}
                            className={cn(
                              "min-h-[340px] rounded-2xl border bg-muted/30 p-3 transition-colors",
                              dragOver === column.status
                                ? "border-primary/50 bg-primary/5"
                                : "border-border/60"
                            )}
                          >
                            <div className="mb-3 flex items-center justify-between px-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    "h-2.5 w-2.5 rounded-full",
                                    accent.dot
                                  )}
                                />
                                <h3 className="text-xs font-bold tracking-wide uppercase">
                                  {column.title}
                                </h3>
                              </div>
                              <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-bold text-muted-foreground tabular-nums shadow-sm">
                                {columnTasks.length}
                              </span>
                            </div>
                            <div className="space-y-2.5">
                              {columnTasks.map((task) => {
                                const StatusIcon = taskStatusIcon(task.status)
                                return (
                                  <article
                                    key={task.id}
                                    draggable={!readOnly}
                                    onDragStart={(event) => {
                                      event.dataTransfer.setData(
                                        "text/plain",
                                        task.id
                                      )
                                      event.dataTransfer.effectAllowed = "move"
                                    }}
                                    onDragEnd={() => setDragOver(null)}
                                    className={cn(
                                      "group relative overflow-hidden rounded-xl border border-border/60 bg-card p-3.5 pl-4 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md",
                                      !readOnly &&
                                        "cursor-grab active:cursor-grabbing",
                                      task.status === "done" && "opacity-75"
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        "absolute inset-y-0 left-0 w-1",
                                        PRIORITY_STYLE[task.priority].dot
                                      )}
                                      aria-hidden
                                    />
                                    <div className="flex items-start gap-2">
                                      <StatusIcon
                                        className={cn(
                                          "mt-0.5 h-4 w-4 shrink-0",
                                          task.status === "done"
                                            ? "text-emerald-500"
                                            : task.status === "in_progress"
                                              ? "text-sky-500"
                                              : "text-muted-foreground"
                                        )}
                                      />
                                      <div className="min-w-0 flex-1">
                                        <p
                                          className={cn(
                                            "text-sm leading-5 font-semibold",
                                            task.status === "done" &&
                                              "text-muted-foreground line-through"
                                          )}
                                        >
                                          {task.title}
                                        </p>
                                        {task.description && (
                                          <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                                            {task.description}
                                          </p>
                                        )}
                                      </div>
                                      <div className="flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                                        <button
                                          type="button"
                                          title="Edit task"
                                          onClick={() => openEditTask(task)}
                                          disabled={readOnly}
                                          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                        >
                                          <Pencil className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          title="Delete task"
                                          onClick={() => void deleteTask(task)}
                                          disabled={readOnly}
                                          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                          className={cn(
                                            "rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize",
                                            PRIORITY_STYLE[task.priority].pill
                                          )}
                                        >
                                          {task.priority}
                                        </span>
                                        {task.due_date && (
                                          <DueChip
                                            due={task.due_date}
                                            finished={task.status === "done"}
                                          />
                                        )}
                                      </div>
                                      <select
                                        aria-label={`Status for ${task.title}`}
                                        className="h-7 max-w-[110px] rounded-md border border-border/60 bg-background px-1.5 text-[11px]"
                                        value={task.status}
                                        onChange={(e) =>
                                          void updateTask(task, {
                                            status: e.target
                                              .value as TaskStatus,
                                          })
                                        }
                                        disabled={readOnly}
                                      >
                                        {TASK_STATUSES.map((item) => (
                                          <option
                                            key={item.value}
                                            value={item.value}
                                          >
                                            {item.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </article>
                                )
                              })}
                              {columnTasks.length === 0 && (
                                <div className="flex min-h-28 items-center justify-center rounded-xl border border-dashed border-border/70 px-3 py-6 text-center text-xs text-muted-foreground">
                                  Drop a task here
                                </div>
                              )}
                            </div>
                          </section>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-border/60 bg-card/80 shadow-sm">
                      <table className="w-full min-w-[680px] text-left text-xs">
                        <thead className="border-b border-border/60 bg-muted/40 text-[10px] tracking-wider text-muted-foreground uppercase">
                          <tr>
                            <th className="px-4 py-3 font-semibold">Task</th>
                            <th className="px-3 py-3 font-semibold">Status</th>
                            <th className="px-3 py-3 font-semibold">
                              Priority
                            </th>
                            <th className="px-3 py-3 font-semibold">Due</th>
                            <th className="px-3 py-3" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50">
                          {projectTasks.map((task) => (
                            <tr
                              key={task.id}
                              className="transition-colors hover:bg-muted/30"
                            >
                              <td className="px-4 py-3">
                                <p
                                  className={cn(
                                    "text-sm font-semibold",
                                    task.status === "done" &&
                                      "text-muted-foreground line-through"
                                  )}
                                >
                                  {task.title}
                                </p>
                                {task.description && (
                                  <p className="mt-1 max-w-sm truncate text-[11px] text-muted-foreground">
                                    {task.description}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-3">
                                <select
                                  aria-label={"Status for " + task.title}
                                  className="h-8 rounded-md border border-border/60 bg-background px-2 text-[11px]"
                                  value={task.status}
                                  onChange={(e) =>
                                    void updateTask(task, {
                                      status: e.target.value as TaskStatus,
                                    })
                                  }
                                  disabled={readOnly}
                                >
                                  {TASK_STATUSES.map((item) => (
                                    <option key={item.value} value={item.value}>
                                      {item.label}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-3">
                                <select
                                  aria-label={"Priority for " + task.title}
                                  className="h-8 rounded-md border border-border/60 bg-background px-2 text-[11px]"
                                  value={task.priority}
                                  onChange={(e) =>
                                    void updateTask(task, {
                                      priority: e.target
                                        .value as ProjectPriority,
                                    })
                                  }
                                  disabled={readOnly}
                                >
                                  {PRIORITIES.map((item) => (
                                    <option key={item.value} value={item.value}>
                                      {item.label}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                {task.due_date ? (
                                  <DueChip
                                    due={task.due_date}
                                    finished={task.status === "done"}
                                  />
                                ) : (
                                  <span className="text-muted-foreground">
                                    —
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-3 text-right">
                                <div className="flex justify-end gap-1">
                                  <button
                                    type="button"
                                    title="Edit task"
                                    onClick={() => openEditTask(task)}
                                    disabled={readOnly}
                                    className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Delete task"
                                    onClick={() => deleteTask(task)}
                                    disabled={readOnly}
                                    className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-destructive"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {projectTasks.length === 0 && (
                        <div className="p-8 text-center text-xs text-muted-foreground">
                          No tasks yet. Add a task to get started.
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Sidebar */}
                <aside className="space-y-4">
                  <Card title="Progress">
                    <SegmentedBar
                      done={completedTasks}
                      inProgress={inProgressTasks}
                      todo={todoTasks}
                      color={color}
                    />
                    <dl className="mt-3 space-y-1.5 text-xs">
                      {[
                        { label: "Done", value: completedTasks, swatch: color },
                        {
                          label: "In progress",
                          value: inProgressTasks,
                          swatch: withAlpha(color, 0.45),
                        },
                        {
                          label: "To do",
                          value: todoTasks,
                          swatch: "var(--muted)",
                        },
                      ].map((row) => (
                        <div
                          key={row.label}
                          className="flex items-center justify-between"
                        >
                          <dt className="flex items-center gap-2 text-muted-foreground">
                            <span
                              className="h-2.5 w-2.5 rounded-sm border border-border/50"
                              style={{ backgroundColor: row.swatch }}
                            />
                            {row.label}
                          </dt>
                          <dd className="font-bold tabular-nums">
                            {row.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </Card>
                  <Card title="Details">
                    <dl className="space-y-3 text-sm">
                      {[
                        {
                          label: "Status",
                          value: statusLabel(selectedProject.status),
                        },
                        {
                          label: "Priority",
                          value: selectedProject.priority,
                          cap: true,
                        },
                        {
                          label: "Start date",
                          value: prettyDate(selectedProject.start_date),
                        },
                        {
                          label: "Due date",
                          value: prettyDate(selectedProject.due_date),
                        },
                        {
                          label: "Created",
                          value: prettyDate(
                            selectedProject.created_at?.slice(0, 10) ?? null
                          ),
                        },
                      ].map((row, index) => (
                        <div
                          key={row.label}
                          className={cn(
                            index > 0 && "border-t border-border/50 pt-3"
                          )}
                        >
                          <dt className="text-[11px] text-muted-foreground">
                            {row.label}
                          </dt>
                          <dd
                            className={cn(
                              "mt-0.5 font-semibold",
                              row.cap && "capitalize"
                            )}
                          >
                            {row.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </Card>
                </aside>
              </div>
              {!readOnly && (
                <RelatedStrip
                  target={{
                    kind: "project",
                    ref: selectedProject.id,
                    title: selectedProject.name,
                  }}
                />
              )}
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive"
                >
                  {error}
                </div>
              )}
            </div>
          )
        })()
      ) : (
        /* ================================== Project list ================================== */
        <div className="space-y-5">
          {/* The page shell already shows the title, so this is just a summary
              line and the primary action (the empty state has its own button). */}
          {projects.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                <span className="font-semibold text-foreground">
                  {statusCount("active")} active
                </span>{" "}
                of {projects.length} projects · {openTasks.length} open tasks
              </p>
              <Button
                onClick={openCreate}
                className="h-10 rounded-xl px-4 shadow-sm"
                disabled={readOnly}
              >
                <Plus className="mr-2 h-4 w-4" />
                New project
              </Button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            >
              {error}
            </div>
          )}

          {projects.length > 0 && (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatTile
                  icon={<Zap className="h-5 w-5" />}
                  label="Active projects"
                  value={statusCount("active")}
                  hint={`${projects.length} in total`}
                />
                <StatTile
                  icon={<ListChecks className="h-5 w-5" />}
                  label="Open tasks"
                  value={openTasks.length}
                  hint={`${workspaceTasks.length - openTasks.length} completed`}
                  tone="info"
                />
                <StatTile
                  icon={<AlertTriangle className="h-5 w-5" />}
                  label="Overdue"
                  value={overdueTasks.length}
                  hint={
                    overdueTasks.length ? "Needs attention" : "Nothing overdue"
                  }
                  tone={overdueTasks.length ? "warn" : "good"}
                />
                <StatTile
                  icon={<TrendingUp className="h-5 w-5" />}
                  label="Done this week"
                  value={doneThisWeek}
                  hint="Tasks completed, last 7 days"
                  tone="good"
                />
              </div>

              <section className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                <Card title="Portfolio" subtitle="Projects by status">
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                    <div className="relative mx-auto h-36 w-36 shrink-0">
                      <svg
                        viewBox="0 0 120 120"
                        className="h-full w-full -rotate-90"
                        role="img"
                        aria-label="Project status distribution"
                      >
                        <circle
                          cx="60"
                          cy="60"
                          r="44"
                          fill="none"
                          strokeWidth="12"
                          className="stroke-muted"
                        />
                        {projectStatusCounts.map((item, i) => {
                          const circumference = 276.46
                          const portion = (n: number) =>
                            projectStatusTotal
                              ? (n / projectStatusTotal) * circumference
                              : 0
                          const segment = portion(item.count)
                          const offset = projectStatusCounts
                            .slice(0, i)
                            .reduce(
                              (sum, entry) => sum + portion(entry.count),
                              0
                            )
                          if (!segment) return null
                          return (
                            <circle
                              key={item.value}
                              cx="60"
                              cy="60"
                              r="44"
                              fill="none"
                              stroke={STATUS_STYLE[item.value].color}
                              strokeWidth="12"
                              strokeDasharray={`${Math.max(0, segment - 2)} ${circumference}`}
                              strokeDashoffset={-offset}
                              strokeLinecap="round"
                            />
                          )
                        })}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-3xl font-extrabold tabular-nums">
                          {projects.length}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          projects
                        </span>
                      </div>
                    </div>
                    <ul className="grid flex-1 grid-cols-2 gap-x-4 gap-y-3">
                      {projectStatusCounts.map((item) => (
                        <li
                          key={item.value}
                          className="flex items-center gap-2.5"
                        >
                          <span
                            className="h-3 w-3 shrink-0 rounded-md"
                            style={{
                              backgroundColor: STATUS_STYLE[item.value].color,
                            }}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold">
                              {item.label}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {item.count} ·{" "}
                              {projectStatusTotal
                                ? Math.round(
                                    (item.count / projectStatusTotal) * 100
                                  )
                                : 0}
                              %
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                </Card>

                <Card
                  title="Task progression"
                  subtitle="Cumulative tasks completed, last 14 days"
                  action={
                    <div className="text-right">
                      <p className="text-2xl leading-none font-extrabold tabular-nums">
                        {activeTrendPoint?.count ??
                          cumulativeTrend[cumulativeTrend.length - 1]?.count ??
                          0}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {activeTrendPoint?.label ?? "Total completed"}
                      </p>
                    </div>
                  }
                >
                  <svg
                    viewBox="0 0 480 164"
                    className="h-40 w-full overflow-visible"
                    role="group"
                    aria-label="Interactive task completion trend for the last 14 days"
                  >
                    <defs>
                      <linearGradient
                        id="task-trend-fill"
                        x1="0"
                        x2="0"
                        y1="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="currentColor"
                          stopOpacity=".28"
                        />
                        <stop
                          offset="100%"
                          stopColor="currentColor"
                          stopOpacity="0"
                        />
                      </linearGradient>
                    </defs>
                    <g className="text-muted-foreground">
                      {[0, 1, 2, 3].map((step) => {
                        const y = 126 - step * 32
                        return (
                          <g key={step}>
                            <line
                              x1="24"
                              y1={y}
                              x2="456"
                              y2={y}
                              stroke="currentColor"
                              strokeOpacity=".18"
                              strokeDasharray="3 5"
                            />
                            <text
                              x="16"
                              y={y + 3}
                              textAnchor="end"
                              fontSize="9"
                              fill="currentColor"
                              opacity=".7"
                            >
                              {Math.round((trendMax * step) / 3)}
                            </text>
                          </g>
                        )
                      })}
                      {trendPoints
                        .filter((_, index) => index % 2 === 0 || index === 13)
                        .map((point) => (
                          <text
                            key={point.label}
                            x={point.x}
                            y="151"
                            textAnchor="middle"
                            fontSize="9"
                            fill="currentColor"
                            opacity=".7"
                          >
                            {point.label}
                          </text>
                        ))}
                    </g>
                    <g className="text-primary">
                      <path d={trendArea} fill="url(#task-trend-fill)" />
                      <path
                        d={trendLine}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {activeTrendPoint && (
                        <line
                          x1={activeTrendPoint.x}
                          y1="18"
                          x2={activeTrendPoint.x}
                          y2="132"
                          stroke="currentColor"
                          strokeOpacity=".4"
                          strokeDasharray="3 4"
                        />
                      )}
                      {trendPoints.map((point) => {
                        const active = activeTrendPoint?.label === point.label
                        return (
                          <g
                            key={point.label}
                            onMouseEnter={() => setActiveTrendPoint(point)}
                            onMouseLeave={() => setActiveTrendPoint(null)}
                            onFocus={() => setActiveTrendPoint(point)}
                            onBlur={() => setActiveTrendPoint(null)}
                            onClick={() =>
                              setActiveTrendPoint((current) =>
                                current?.label === point.label ? null : point
                              )
                            }
                            tabIndex={0}
                            role="button"
                            aria-label={`${point.label}: ${point.count} cumulative tasks completed`}
                            className="cursor-pointer outline-none"
                          >
                            <circle
                              cx={point.x}
                              cy={point.y}
                              r="11"
                              fill="transparent"
                            />
                            <circle
                              cx={point.x}
                              cy={point.y}
                              r={active ? 5.5 : 3.2}
                              strokeWidth={active ? 3 : 2}
                              stroke="currentColor"
                              className="fill-card transition-all"
                            />
                          </g>
                        )
                      })}
                    </g>
                  </svg>
                </Card>
              </section>
            </>
          )}

          {/* Toolbar */}
          {projects.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border/60 bg-muted/40 p-1">
                {[
                  { value: "all", label: "All" },
                  { value: "active", label: "Active" },
                  { value: "planning", label: "Planning" },
                  { value: "on_hold", label: "On hold" },
                  { value: "completed", label: "Completed" },
                ].map((item) => (
                  <button
                    key={item.value}
                    onClick={() => setFilter(item.value as typeof filter)}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                      filter === item.value
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {item.label}
                    <span className="ml-1.5 text-[10px] opacity-60">
                      {item.value === "all"
                        ? projects.length
                        : statusCount(item.value as ProjectStatus)}
                    </span>
                  </button>
                ))}
              </div>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <div className="relative flex-1 sm:w-60 sm:flex-none">
                  <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search projects…"
                    className="h-9 rounded-xl pl-9"
                  />
                </div>
                <select
                  aria-label="Sort projects"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-medium"
                >
                  <option value="recent">Recently updated</option>
                  <option value="due">Due date</option>
                  <option value="progress">Progress</option>
                  <option value="name">Name</option>
                </select>
              </div>
            </div>
          )}

          {/* Cards */}
          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {[1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-56 animate-pulse rounded-2xl bg-muted/50"
                />
              ))}
            </div>
          ) : filteredProjects.length ? (
            <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {filteredProjects.map((project) => {
                const list = tasks.filter(
                  (task) => task.project_id === project.id
                )
                const done = list.filter(
                  (task) => task.status === "done"
                ).length
                const doing = list.filter(
                  (task) => task.status === "in_progress"
                ).length
                const pct = list.length
                  ? Math.round((done / list.length) * 100)
                  : 0
                const color = safeColor(project.color)
                const overdue = list.filter(
                  (task) =>
                    task.status !== "done" &&
                    task.due_date &&
                    task.due_date < today
                ).length
                return (
                  <button
                    key={project.id}
                    onClick={() => setSelectedProjectId(project.id)}
                    className="group relative min-w-0 overflow-hidden rounded-2xl border border-border/60 bg-card p-5 text-left shadow-sm transition-all hover:-translate-y-1 hover:border-primary/30 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span
                      className="absolute inset-x-0 top-0 h-1"
                      style={{
                        background: `linear-gradient(90deg, ${color}, ${withAlpha(color, 0.25)})`,
                      }}
                      aria-hidden
                    />
                    <div
                      className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full opacity-0 blur-2xl transition-opacity group-hover:opacity-100"
                      style={{ backgroundColor: withAlpha(color, 0.18) }}
                      aria-hidden
                    />
                    <div className="relative mb-4 flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold"
                          style={{
                            color,
                            backgroundColor: withAlpha(color, 0.14),
                          }}
                        >
                          {project.name.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold tracking-tight">
                            {project.name}
                          </h3>
                          <span
                            className={cn(
                              "mt-1 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                              STATUS_STYLE[project.status].pill
                            )}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{
                                backgroundColor:
                                  STATUS_STYLE[project.status].color,
                              }}
                            />
                            {statusLabel(project.status)}
                          </span>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize",
                          PRIORITY_STYLE[project.priority].pill
                        )}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            PRIORITY_STYLE[project.priority].dot
                          )}
                        />
                        {project.priority}
                      </span>
                    </div>
                    <p className="relative mb-5 line-clamp-2 min-h-10 text-xs leading-5 text-muted-foreground">
                      {project.description || "No description added yet."}
                    </p>
                    <div className="relative mb-2 flex items-end justify-between">
                      <div>
                        <span className="text-2xl font-extrabold tabular-nums">
                          {pct}%
                        </span>
                        <span className="ml-1 text-[11px] text-muted-foreground">
                          complete
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {done}/{list.length} tasks
                      </span>
                    </div>
                    <SegmentedBar
                      done={done}
                      inProgress={doing}
                      todo={list.length - done - doing}
                      color={color}
                    />
                    <div className="relative mt-4 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        {overdue ? (
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            {overdue} overdue
                          </span>
                        ) : (
                          `${list.length - done} remaining`
                        )}
                      </span>
                      <DueChip
                        due={project.due_date}
                        finished={project.status === "completed"}
                      />
                    </div>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/40 px-5 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <FolderKanban className="h-7 w-7" />
              </span>
              <h2 className="mt-4 text-base font-bold">
                {projects.length
                  ? "No matching projects"
                  : "Create your first project"}
              </h2>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                {projects.length
                  ? "Try another search or choose a different filter."
                  : "Start by adding a project to organise work, tasks and deadlines."}
              </p>
              {projects.length === 0 && (
                <Button
                  className="mt-5 rounded-xl"
                  onClick={openCreate}
                  disabled={readOnly}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Create project
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
