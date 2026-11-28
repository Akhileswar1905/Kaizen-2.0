import { useCallback, useEffect, useMemo, useState } from "react"
import { format, parseISO } from "date-fns"
import { CalendarDays, CheckCircle2, Circle, Clock3,
  FolderKanban, Pencil, Plus, Search, Trash2, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useAuth } from "@/contexts/AuthContext"
import { supabase } from "@/lib/supabase"
import { cn } from "@/lib/utils"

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
const EMPTY_FORM: ProjectForm = {
  name: "", description: "", status: "active", priority: "medium",
  color: "#64748b", start_date: format(new Date(), "yyyy-MM-dd"), due_date: "",
}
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
const statusLabel = (status: ProjectStatus) =>
  PROJECT_STATUSES.find((item) => item.value === status)?.label ?? status
const priorityClass: Record<ProjectPriority, string> = {
  low: "text-muted-foreground bg-muted",
  medium: "text-foreground/75 bg-muted",
  high: "text-amber-700 bg-amber-500/10 dark:text-amber-300",
}
const taskStatusIcon = (status: TaskStatus) => {
  if (status === "done") return CheckCircle2
  if (status === "in_progress") return Clock3
  return Circle
}
const prettyDate = (value: string | null) => {
  if (!value) return "No deadline"
  try { return format(parseISO(value), "MMM d, yyyy") } catch { return value }
}

function ProjectDialog({
  open, initial, saving, onClose, onSave,
}: {
  open: boolean
  initial: ProjectForm
  saving: boolean
  onClose: () => void
  onSave: (form: ProjectForm) => void
}) {
  const [form, setForm] = useState(initial)
  useEffect(() => { if (open) setForm(initial) }, [open, initial])
  if (!open) return null
  const update = (key: keyof ProjectForm, value: string) =>
    setForm((current) => ({ ...current, [key]: value }))
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-background/70 p-3 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <form onSubmit={(event) => { event.preventDefault(); onSave(form) }} className="max-h-[90vh] w-full max-w-xl space-y-5 overflow-y-auto rounded-2xl border border-border/70 bg-card p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div><h2 className="text-lg font-bold">{initial.name ? "Edit project" : "New project"}</h2><p className="mt-1 text-sm text-muted-foreground">Give this project a name and a clear direction.</p></div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose}><X className="h-4 w-4" /></Button>
        </div>
        <div className="space-y-2"><label className="text-sm font-semibold">Project name</label><Input autoFocus required maxLength={90} placeholder="e.g. Portfolio redesign" value={form.name} onChange={(e) => update("name", e.target.value)} /></div>
        <div className="space-y-2"><label className="text-sm font-semibold">Description</label><Textarea rows={3} placeholder="What are you trying to accomplish?" value={form.description} onChange={(e) => update("description", e.target.value)} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2"><label className="text-sm font-semibold">Status</label><select className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" value={form.status} onChange={(e) => update("status", e.target.value)}>{PROJECT_STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
          <div className="space-y-2"><label className="text-sm font-semibold">Priority</label><select className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" value={form.priority} onChange={(e) => update("priority", e.target.value)}>{PRIORITIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
          <div className="space-y-2"><label className="text-sm font-semibold">Start date</label><Input type="date" value={form.start_date} onChange={(e) => update("start_date", e.target.value)} /></div>
          <div className="space-y-2"><label className="text-sm font-semibold">Target date</label><Input type="date" value={form.due_date} onChange={(e) => update("due_date", e.target.value)} /></div>
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold">Project colour</label>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-muted/20 p-3">
            <label className="relative flex h-12 w-12 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-border shadow-sm" style={{ backgroundColor: /^#[0-9a-fA-F]{6}$/.test(form.color) ? form.color : "#64748b" }}>
              <input type="color" aria-label="Choose project colour" value={/^#[0-9a-fA-F]{6}$/.test(form.color) ? form.color : "#64748b"} onChange={(event) => update("color", event.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
              <span className="pointer-events-none text-xs font-bold text-white drop-shadow">Aa</span>
            </label>
            <div className="min-w-0 flex-1">
              <label className="mb-1 block text-xs text-muted-foreground">HEX value</label>
              <Input value={form.color} maxLength={7} placeholder="#64748b" onChange={(event) => update("color", event.target.value)} className="h-9 font-mono uppercase" />
            </div>
            <span className="text-xs text-muted-foreground">Choose any colour</span>
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-border/60 pt-4"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !form.name.trim()}>{saving ? "Saving…" : "Save project"}</Button></div>
      </form>
    </div>
  )
}

export function ProjectManagementView({ customPageId, readOnly = false }: { customPageId: string; readOnly?: boolean }) {
  const { user } = useAuth()
  const [projects, setProjects] = useState<Project[]>([])
  const [tasks, setTasks] = useState<ProjectTask[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [form, setForm] = useState<ProjectForm>(EMPTY_FORM)
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<"all" | ProjectStatus>("all")
  const [pendingConfirmation, setPendingConfirmation] = useState<{ title: string; description: string; action: () => Promise<void> } | null>(null)
  const [newTaskTitle, setNewTaskTitle] = useState("")
  const [newTaskDescription, setNewTaskDescription] = useState("")
  const [newTaskPriority, setNewTaskPriority] = useState<ProjectPriority>("medium")
  const [newTaskDueDate, setNewTaskDueDate] = useState("")
  const [taskDialogOpen, setTaskDialogOpen] = useState(false)
  const [activeTrendPoint, setActiveTrendPoint] = useState<{ x: number; y: number; label: string; count: number } | null>(null)
  const [editingTask, setEditingTask] = useState<ProjectTask | null>(null)
  const [taskView, setTaskView] = useState<"board" | "table">("board")

  const loadData = useCallback(async () => {
    if (!user?.id) { setProjects([]); setTasks([]); setLoading(false); return }
    setLoading(true)
    setError(null)
    const [projectResult, taskResult] = await Promise.all([
      supabase.from("projects").select("*").eq("user_id", user.id).eq("custom_page_id", customPageId).order("updated_at", { ascending: false }),
      supabase.from("project_tasks").select("*").eq("user_id", user.id).order("sort_order").order("created_at"),
    ])
    if (projectResult.error || taskResult.error) {
      const message = projectResult.error?.message ?? taskResult.error?.message ?? "Unable to load projects."
      setError(message.includes("does not exist") ? "Project storage is not set up yet. Run database/project_management.sql in your Supabase SQL Editor, then reload this page." : message)
    } else {
      setProjects((projectResult.data ?? []) as Project[])
      setTasks((taskResult.data ?? []) as ProjectTask[])
    }
    setLoading(false)
  }, [user?.id, customPageId])

  useEffect(() => { void loadData() }, [loadData])

  const selectedProject = projects.find((project) => project.id === selectedProjectId) ?? null
  const projectTasks = useMemo(() => tasks.filter((task) => task.project_id === selectedProjectId), [tasks, selectedProjectId])
  const completedTasks = projectTasks.filter((task) => task.status === "done").length
  const progress = projectTasks.length ? Math.round((completedTasks / projectTasks.length) * 100) : 0
  const filteredProjects = useMemo(() => projects.filter((project) => {
    const matchesSearch = (project.name + " " + project.description).toLowerCase().includes(search.toLowerCase())
    return matchesSearch && (filter === "all" || project.status === filter)
  }), [projects, search, filter])

  const openCreate = () => { setEditingProject(null); setForm(EMPTY_FORM); setDialogOpen(true) }
  const openEdit = (project: Project) => {
    setEditingProject(project)
    setForm({ name: project.name, description: project.description ?? "", status: project.status, priority: project.priority, color: project.color, start_date: project.start_date ?? "", due_date: project.due_date ?? "" })
    setDialogOpen(true)
  }
  const saveProject = async (value: ProjectForm) => {
    if (!user?.id || readOnly) return
    setSaving(true); setError(null)
    const payload = {
      custom_page_id: customPageId, name: value.name.trim(), description: value.description.trim(), status: value.status,
      priority: value.priority, color: value.color, start_date: value.start_date || null,
      due_date: value.due_date || null, updated_at: new Date().toISOString(),
    }
    const result = editingProject
      ? await supabase.from("projects").update(payload).eq("id", editingProject.id).eq("user_id", user.id).select().single()
      : await supabase.from("projects").insert({ ...payload, user_id: user.id }).select().single()
    setSaving(false)
    if (result.error) { setError(result.error.message); return }
    const saved = result.data as Project
    setProjects((current) => editingProject ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current])
    setSelectedProjectId(saved.id)
    setDialogOpen(false)
  }
  const deleteProject = (project: Project) => {
    if (readOnly || !user?.id) return
    setPendingConfirmation({
      title: "Delete project?",
      description: `“${project.name}” and all its project tasks will be permanently deleted.`,
      action: async () => {
        const { error: deleteError } = await supabase.from("projects").delete().eq("id", project.id).eq("user_id", user.id)
        if (deleteError) { setError(deleteError.message); return }
        setProjects((current) => current.filter((item) => item.id !== project.id))
        setTasks((current) => current.filter((task) => task.project_id !== project.id))
        setSelectedProjectId(null)
      },
    })
  }
  const addTask = async (event: React.FormEvent) => {
    event.preventDefault()
    if (readOnly || !user?.id || !selectedProject || !newTaskTitle.trim()) return
    setSaving(true); setError(null)
    const { data, error: insertError } = await supabase.from("project_tasks").insert({
      project_id: selectedProject.id, user_id: user.id, title: newTaskTitle.trim(),
      description: newTaskDescription.trim(), status: "todo", priority: newTaskPriority,
      due_date: newTaskDueDate || null, sort_order: projectTasks.length,
    }).select().single()
    setSaving(false)
    if (insertError) { setError(insertError.message); return }
    setTasks((current) => [...current, data as ProjectTask])
    setNewTaskTitle(""); setNewTaskDescription(""); setNewTaskPriority("medium"); setNewTaskDueDate(""); setTaskDialogOpen(false)
  }
  const updateTask = async (task: ProjectTask, changes: Partial<Pick<ProjectTask, "status" | "priority" | "title" | "description" | "due_date">>) => {
    if (readOnly) return
    const { data, error: updateError } = await supabase.from("project_tasks").update({ ...changes, updated_at: new Date().toISOString() }).eq("id", task.id).eq("user_id", user?.id).select().single()
    if (updateError) { setError(updateError.message); return }
    setTasks((current) => current.map((item) => item.id === task.id ? data as ProjectTask : item))
  }
  const openEditTask = (task: ProjectTask) => {
    setEditingTask(task)
    setNewTaskTitle(task.title)
    setNewTaskDescription(task.description || "")
    setNewTaskPriority(task.priority)
    setNewTaskDueDate(task.due_date || "")
    setTaskDialogOpen(true)
  }
  const saveTask = async (event: React.FormEvent) => {
    if (!editingTask) return addTask(event)
    event.preventDefault()
    if (readOnly || !newTaskTitle.trim()) return
    setSaving(true); setError(null)
    await updateTask(editingTask, {
      title: newTaskTitle.trim(),
      description: newTaskDescription.trim(),
      priority: newTaskPriority,
      due_date: newTaskDueDate || null,
    })
    setSaving(false)
    setEditingTask(null)
    setTaskDialogOpen(false)
    setNewTaskTitle(""); setNewTaskDescription(""); setNewTaskPriority("medium"); setNewTaskDueDate("")
  }
  const deleteTask = (task: ProjectTask) => {
    if (readOnly) return
    setPendingConfirmation({
      title: "Delete task?",
      description: `“${task.title}” will be permanently deleted from this project.`,
      action: async () => {
        const { error: deleteError } = await supabase.from("project_tasks").delete().eq("id", task.id).eq("user_id", user?.id)
        if (deleteError) { setError(deleteError.message); return }
        setTasks((current) => current.filter((item) => item.id !== task.id))
      },
    })
  }

  const statusCount = (status: ProjectStatus) => projects.filter((project) => project.status === status).length
  const projectStatusCounts = PROJECT_STATUSES.map((status) => ({ ...status, count: statusCount(status.value) }))
  const projectStatusTotal = projectStatusCounts.reduce((sum, item) => sum + item.count, 0)
  const projectIds = new Set(projects.map((project) => project.id))
  const workspaceTasks = tasks.filter((task) => projectIds.has(task.project_id))
  const completionTrend = Array.from({ length: 14 }, (_, index) => {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - (13 - index))
    const key = format(date, "yyyy-MM-dd")
    const count = workspaceTasks.filter((task) => task.status === "done" && task.updated_at && format(parseISO(task.updated_at), "yyyy-MM-dd") === key).length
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
    { status: "todo", title: "To do" }, { status: "in_progress", title: "In progress" }, { status: "done", title: "Done" },
  ]

  return (
    <div className="min-h-screen bg-background text-foreground">
      {taskDialogOpen && selectedProject && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-background/70 p-3 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) setTaskDialogOpen(false) }}>
          <form onSubmit={saveTask} className="w-full max-w-lg space-y-5 rounded-2xl border border-border/70 bg-card p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-4"><div><h2 className="text-lg font-bold">{editingTask ? "Edit task" : "Add task"}</h2><p className="mt-1 text-sm text-muted-foreground">{editingTask ? "Update this work item." : `Create a work item in ${selectedProject.name}.`}</p></div><Button type="button" variant="ghost" size="icon" onClick={() => setTaskDialogOpen(false)}><X className="h-4 w-4" /></Button></div>
            <div className="space-y-2"><label className="text-sm font-semibold">Task name</label><Input autoFocus required maxLength={120} value={newTaskTitle} onChange={(e) => setNewTaskTitle(e.target.value)} placeholder="What needs to get done?" /></div>
            <div className="space-y-2"><label className="text-sm font-semibold">Description</label><Textarea rows={3} value={newTaskDescription} onChange={(e) => setNewTaskDescription(e.target.value)} placeholder="Add a little context (optional)" /></div>
            <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><label className="text-sm font-semibold">Priority</label><select aria-label="Task priority" className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" value={newTaskPriority} onChange={(e) => setNewTaskPriority(e.target.value as ProjectPriority)}>{PRIORITIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div><div className="space-y-2"><label className="text-sm font-semibold">Due date</label><Input aria-label="Task due date" type="date" value={newTaskDueDate} onChange={(e) => setNewTaskDueDate(e.target.value)} /></div></div>
            <div className="flex justify-end gap-2 border-t border-border/60 pt-4"><Button type="button" variant="outline" onClick={() => setTaskDialogOpen(false)}>Cancel</Button><Button type="submit" disabled={readOnly || saving || !newTaskTitle.trim()}>{saving ? (editingTask ? "Saving…" : "Adding…") : (editingTask ? "Save changes" : "Create task")}</Button></div>
          </form>
        </div>
      )}
      <ProjectDialog open={dialogOpen} initial={form} saving={saving} onClose={() => setDialogOpen(false)} onSave={(value) => void saveProject(value)} />
      {pendingConfirmation && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-background/65 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPendingConfirmation(null) }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="project-confirm-title" className="w-full max-w-sm rounded-2xl border border-border/70 bg-card p-5 shadow-2xl">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-destructive/10 text-destructive"><Trash2 className="h-5 w-5" /></div>
            <h2 id="project-confirm-title" className="text-base font-semibold">{pendingConfirmation.title}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{pendingConfirmation.description}</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPendingConfirmation(null)}>Cancel</Button>
              <Button variant="destructive" onClick={() => { const action = pendingConfirmation.action; setPendingConfirmation(null); void action() }}>Delete</Button>
            </div>
          </div>
        </div>
      )}
      {selectedProject ? (
        <div className="mx-auto max-w-[1500px]">
          <div className="sticky top-0 z-20 border-b border-border/60 bg-background/90 px-4 py-3 backdrop-blur-xl sm:px-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm"><button onClick={() => setSelectedProjectId(null)} className="font-medium text-muted-foreground transition-colors hover:text-foreground">Projects</button><span className="text-muted-foreground/50">/</span><span className="truncate font-semibold text-foreground">{selectedProject.name}</span></nav>
              </div>
              <div className="flex items-center gap-2">
                <span className="hidden rounded-md border border-border px-2.5 py-1.5 text-xs font-medium sm:inline-flex">{statusLabel(selectedProject.status)}</span>
                <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => openEdit(selectedProject)} disabled={readOnly}><Pencil className="mr-2 h-3.5 w-3.5" />Edit</Button>
                <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg text-muted-foreground hover:text-destructive" onClick={() => void deleteProject(selectedProject)} disabled={readOnly} aria-label="Delete project"><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
          </div>
          <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_270px]">
            <main className="min-w-0 px-4 py-3 sm:px-7 sm:py-4">
              <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
                <div className="max-w-2xl"><div className="mb-2 flex flex-wrap items-center gap-2"><span className="rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wider" style={{ color: selectedProject.color, backgroundColor: selectedProject.color + "18" }}>{selectedProject.priority} priority</span>{selectedProject.due_date && <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" />Due {prettyDate(selectedProject.due_date)}</span>}</div><p className="text-sm leading-6 text-muted-foreground">{selectedProject.description || "Organise the work and keep progress moving."}</p></div>
                <span className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs font-medium text-muted-foreground">Kanban board</span>
              </div>
              <div className="mb-7 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-border/60 bg-card/70 p-4"><p className="text-xs text-muted-foreground">Completion</p><div className="mt-1 flex items-baseline gap-1"><span className="text-2xl font-bold tabular-nums">{progress}%</span><span className="text-xs text-muted-foreground">done</span></div><div className="mt-3 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full transition-all" style={{ width: progress + "%", backgroundColor: selectedProject.color }} /></div></div>
                <div className="rounded-2xl border border-border/60 bg-card/70 p-4"><p className="text-xs text-muted-foreground">Total tasks</p><p className="mt-1 text-2xl font-bold tabular-nums">{projectTasks.length}</p><p className="mt-1 text-xs text-muted-foreground">{completedTasks} completed · {projectTasks.length - completedTasks} remaining</p></div>
                <div className="rounded-xl border border-border/70 bg-card p-4"><p className="text-xs text-muted-foreground">Target date</p><p className="mt-1 text-lg font-bold">{prettyDate(selectedProject.due_date)}</p><p className="mt-1 text-xs text-muted-foreground">Project deadline</p></div>
              </div>
              <section>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-base font-bold">Work items</h3><p className="mt-0.5 text-xs text-muted-foreground">Plan, track and move work forward.</p></div><div className="flex items-center gap-3"><span className="text-xs text-muted-foreground">{projectTasks.length} items</span><div className="flex rounded-lg border border-border/60 bg-muted/30 p-1"><button onClick={()=>setTaskView("board")} className={cn("rounded-md px-3 py-1.5 text-[11px] font-medium",taskView==="board"?"bg-card text-foreground shadow-sm":"text-muted-foreground")}>Board</button><button onClick={()=>setTaskView("table")} className={cn("rounded-md px-3 py-1.5 text-[11px] font-medium",taskView==="table"?"bg-card text-foreground shadow-sm":"text-muted-foreground")}>Table</button></div><Button size="sm" className="h-9 rounded-lg" onClick={() => { setEditingTask(null); setNewTaskTitle(""); setNewTaskDescription(""); setNewTaskPriority("medium"); setNewTaskDueDate(""); setTaskDialogOpen(true) }} disabled={readOnly}><Plus className="mr-1.5 h-4 w-4" />Add task</Button></div></div>
                {taskView === "board" ? (
                                  <div className="grid gap-3 lg:grid-cols-3">{taskColumns.map((column) => {
                  const columnTasks = projectTasks.filter((task) => task.status === column.status)
                  return <section key={column.status} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
                    event.preventDefault()
                    const taskId = event.dataTransfer.getData("text/plain")
                    const draggedTask = projectTasks.find((task) => task.id === taskId)
                    if (draggedTask && draggedTask.status !== column.status) void updateTask(draggedTask, { status: column.status })
                  }} className="min-h-[360px] rounded-2xl border border-border/60 bg-muted/25 p-3 transition-colors">
                    <div className="mb-3 flex items-center justify-between border-b border-border/50 px-1 pb-3"><div className="flex items-center gap-2"><span className={cn("h-2 w-2 rounded-full ring-4", column.status === "done" ? "bg-emerald-500 ring-emerald-500/10" : column.status === "in_progress" ? "bg-blue-500 ring-blue-500/10" : "bg-muted-foreground/50 ring-muted-foreground/10")} /><h4 className="text-xs font-semibold">{column.title}</h4></div><span className="font-mono text-[10px] text-muted-foreground">{String(columnTasks.length).padStart(2,"0")}</span></div>
                    <div className="min-h-[290px] space-y-2">{columnTasks.map((task) => {
                      const StatusIcon = taskStatusIcon(task.status)
                      return <article key={task.id} draggable={!readOnly} onDragStart={(event) => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.effectAllowed = "move" }} className={cn("rounded-xl border border-border/60 bg-card p-3.5 transition-all", !readOnly && "cursor-grab active:cursor-grabbing", "hover:border-primary/20", task.status === "done" && "opacity-80")}>
                        <div className="flex items-start gap-2"><StatusIcon className={cn("mt-0.5 h-4 w-4 shrink-0", task.status === "done" ? "text-emerald-600" : "text-muted-foreground")} /><div className="min-w-0 flex-1"><p className={cn("text-sm font-medium leading-5", task.status === "done" && "text-muted-foreground line-through")}>{task.title}</p>{task.description && <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{task.description}</p>}<div className="mt-3 flex flex-wrap items-center gap-2"><span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium capitalize", priorityClass[task.priority])}>{task.priority}</span>{task.due_date && <span className="text-[10px] text-muted-foreground">{prettyDate(task.due_date)}</span>}</div></div><button type="button" title="Edit task" onClick={() => openEditTask(task)} disabled={readOnly} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button><button type="button" title="Delete task" onClick={() => void deleteTask(task)} disabled={readOnly} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button></div>
                        <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-2"><span className="text-[10px] text-muted-foreground">Drag to move</span><select aria-label={`Status for ${task.title}`} className="h-7 max-w-[125px] rounded-md border border-border/60 bg-background px-2 text-[10px]" value={task.status} onChange={(e) => void updateTask(task, { status: e.target.value as TaskStatus })} disabled={readOnly}>{TASK_STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
                      </article>
                    })}{columnTasks.length === 0 && <div className="flex min-h-28 items-center justify-center rounded-xl border border-dashed border-border/60 px-3 py-6 text-center text-[11px] text-muted-foreground">Drop a task here</div>}</div>
                  </section>
                })}</div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-border/60 bg-card">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="border-b border-border/60 bg-muted/30 text-[10px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-4 py-3 font-semibold">Task</th><th className="px-3 py-3 font-semibold">Status</th><th className="px-3 py-3 font-semibold">Priority</th><th className="px-3 py-3 font-semibold">Due date</th><th className="px-3 py-3"/></tr></thead>
                      <tbody className="divide-y divide-border/50">{projectTasks.map((task) => <tr key={task.id} className="hover:bg-muted/20"><td className="px-4 py-3"><p className={cn("font-medium",task.status==="done"&&"text-muted-foreground line-through")}>{task.title}</p>{task.description&&<p className="mt-1 max-w-sm truncate text-[10px] text-muted-foreground">{task.description}</p>}</td><td className="px-3 py-3"><select aria-label={"Status for "+task.title} className="h-8 rounded-md border border-border/60 bg-background px-2 text-[11px]" value={task.status} onChange={(e)=>void updateTask(task,{status:e.target.value as TaskStatus})} disabled={readOnly}>{TASK_STATUSES.map((item)=><option key={item.value} value={item.value}>{item.label}</option>)}</select></td><td className="px-3 py-3"><select aria-label={"Priority for "+task.title} className="h-8 rounded-md border border-border/60 bg-background px-2 text-[11px]" value={task.priority} onChange={(e)=>void updateTask(task,{priority:e.target.value as ProjectPriority})} disabled={readOnly}>{PRIORITIES.map((item)=><option key={item.value} value={item.value}>{item.label}</option>)}</select></td><td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{prettyDate(task.due_date)}</td><td className="px-3 py-3 text-right"><div className="flex justify-end gap-1"><button type="button" title="Edit task" onClick={()=>openEditTask(task)} disabled={readOnly} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="h-3.5 w-3.5"/></button><button type="button" title="Delete task" onClick={()=>deleteTask(task)} disabled={readOnly} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="h-3.5 w-3.5"/></button></div></td></tr>)}</tbody>
                    </table>
                    {projectTasks.length===0&&<div className="p-8 text-center text-xs text-muted-foreground">No tasks yet. Add a task above to get started.</div>}
                  </div>
                )}
              </section>
            </main>
            <aside className="border-t border-border/70 bg-muted/15 px-4 py-6 lg:min-h-[calc(100vh-65px)] lg:border-l lg:border-t-0 lg:px-5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Project details</h3>
              <div className="mt-4 space-y-4">
                <div><p className="text-[11px] text-muted-foreground">Status</p><p className="mt-1 text-sm font-semibold">{statusLabel(selectedProject.status)}</p></div><div className="border-t border-border/60 pt-3"><p className="text-[11px] text-muted-foreground">Priority</p><p className="mt-1 text-sm font-semibold capitalize">{selectedProject.priority}</p></div><div className="border-t border-border/60 pt-3"><p className="text-[11px] text-muted-foreground">Start date</p><p className="mt-1 text-sm font-semibold">{prettyDate(selectedProject.start_date)}</p></div><div className="border-t border-border/60 pt-3"><p className="text-[11px] text-muted-foreground">Due date</p><p className="mt-1 text-sm font-semibold">{prettyDate(selectedProject.due_date)}</p></div><div className="border-t border-border/60 pt-3"><p className="text-[11px] text-muted-foreground">Created</p><p className="mt-1 text-sm font-semibold">{prettyDate(selectedProject.created_at?.slice(0,10) ?? null)}</p></div>
              </div>
              <div className="mt-7 rounded-xl border border-border/70 bg-card p-3"><p className="text-xs font-semibold">Project health</p><div className="mt-3 flex items-center justify-between text-xs"><span className="text-muted-foreground">Tasks completed</span><span className="font-bold">{completedTasks}/{projectTasks.length}</span></div><div className="mt-2 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: progress + "%", backgroundColor: selectedProject.color }} /></div></div>
            </aside>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-7 sm:py-8">
          <header className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-border/40 pb-2"><nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">Workspace</span><span className="text-muted-foreground/50">/</span><span className="font-semibold text-foreground">Projects</span></nav><Button onClick={openCreate} className="h-10 rounded-xl px-4" disabled={readOnly}><Plus className="mr-2 h-4 w-4" />New project</Button></header>
          <section className="mb-4 grid gap-3 xl:grid-cols-2">
            <div className="rounded-2xl border border-border/60 bg-card/70 p-4 sm:p-5">
              <div className="mb-5"><h2 className="text-sm font-semibold">Project distribution</h2><p className="mt-1 text-xs text-muted-foreground">A snapshot of your initiatives by status</p></div>
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <div className="relative mx-auto h-36 w-36 shrink-0">
                  <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label="Project status distribution"><circle cx="60" cy="60" r="44" fill="none" stroke="currentColor" strokeOpacity=".08" strokeWidth="12" />
                    {projectStatusCounts.map((item, i) => { const circumference = 276.46; const segment = projectStatusTotal ? item.count / projectStatusTotal * circumference : 0; const offset = projectStatusCounts.slice(0, i).reduce((sum, entry) => sum + (projectStatusTotal ? entry.count / projectStatusTotal * circumference : 0), 0); return <circle key={item.value} cx="60" cy="60" r="44" fill="none" stroke={["#94a3b8","#64748b","#d6a44a","#4d9b78"][i]} strokeWidth="12" strokeDasharray={segment + " " + circumference} strokeDashoffset={-offset} /> })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-2xl font-semibold tabular-nums">{projects.length}</span><span className="text-[10px] text-muted-foreground">projects</span></div>
                </div>
                <div className="grid flex-1 grid-cols-2 gap-x-5 gap-y-3">{projectStatusCounts.map((item,i)=><div key={item.value} className="flex items-center gap-2.5"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{backgroundColor:["#94a3b8","#64748b","#d6a44a","#4d9b78"][i]}}/><div className="min-w-0"><p className="text-xs font-medium">{item.label}</p><p className="text-[11px] text-muted-foreground">{item.count} projects</p></div></div>)}</div>
              </div>
            </div>
            <div className="rounded-2xl border border-border/60 bg-card/70 p-4 sm:p-5">
              <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Task progression</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Cumulative tasks completed over the last 14 days</p>
                </div>
                <div className="text-right">
                  <p className="text-xl font-semibold tabular-nums">{activeTrendPoint?.count ?? cumulativeTrend[cumulativeTrend.length - 1]?.count ?? 0}</p>
                  <p className="text-[10px] text-muted-foreground">{activeTrendPoint?.label ?? "Total completed"}</p>
                </div>
              </div>
              <div className="relative">
                <svg viewBox="0 0 480 164" className="h-40 w-full overflow-visible" role="group" aria-label="Interactive task completion trend for the last 14 days">
                  <defs>
                    <linearGradient id="task-trend-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".18" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" /></linearGradient>
                  </defs>
                  {[0, 1, 2, 3].map((step) => {
                    const y = 126 - step * 32
                    return <g key={step}><line x1="24" y1={y} x2="456" y2={y} stroke="currentColor" strokeOpacity=".10" strokeDasharray="3 5" /><text x="16" y={y + 3} textAnchor="end" fontSize="9" fill="currentColor" opacity=".5">{Math.round((trendMax * step) / 3)}</text></g>
                  })}
                  <path d={trendArea} fill="url(#task-trend-fill)" />
                  <path d={trendLine} fill="none" stroke="hsl(var(--primary))" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                  {trendPoints.map((point) => <g key={point.label} onMouseEnter={() => setActiveTrendPoint(point)} onMouseLeave={() => setActiveTrendPoint(null)} onFocus={() => setActiveTrendPoint(point)} onBlur={() => setActiveTrendPoint(null)} onClick={() => setActiveTrendPoint((current) => current?.label === point.label ? null : point)} tabIndex={0} role="button" aria-label={`${point.label}: ${point.count} cumulative tasks completed`} className="cursor-pointer outline-none">
                    <circle cx={point.x} cy={point.y} r="11" fill="transparent" />
                    <circle cx={point.x} cy={point.y} r={activeTrendPoint?.label === point.label ? "5.5" : "3"} fill="hsl(var(--card))" stroke="hsl(var(--primary))" strokeWidth={activeTrendPoint?.label === point.label ? "3" : "2"} />
                  </g>)}
                  {activeTrendPoint && <line x1={activeTrendPoint.x} y1="18" x2={activeTrendPoint.x} y2="132" stroke="hsl(var(--primary))" strokeOpacity=".35" strokeDasharray="3 4" />}
                  {trendPoints.filter((_, index) => index % 2 === 0 || index === 13).map((point) => <text key={point.label} x={point.x} y="151" textAnchor="middle" fontSize="9" fill="currentColor" opacity=".55">{point.label}</text>)}
                </svg>
                <p className="mt-1 text-center text-[10px] text-muted-foreground">Hover or tap a point to inspect progress</p>
              </div>
            </div>
          </section>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border/60 bg-muted/25 p-1">
                {[{value:"all",label:"All"},{value:"active",label:"Active"},{value:"planning",label:"Planning"},{value:"on_hold",label:"On hold"},{value:"completed",label:"Completed"}].map((item) => <button key={item.value} onClick={() => setFilter(item.value as typeof filter)} className={cn("rounded-lg px-3 py-1.5 text-xs transition-colors",filter===item.value?"bg-card font-semibold text-foreground shadow-sm":"text-muted-foreground hover:text-foreground")}>{item.label}<span className="ml-1.5 text-[10px] opacity-60">{item.value==="all"?projects.length:statusCount(item.value as ProjectStatus)}</span></button>)}
              </div>
              <div className="relative w-full sm:w-64"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/><Input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search projects…" className="h-9 rounded-xl pl-9"/></div>
            </div>
            <main className="min-w-0">
              <div className="mb-4 flex items-center justify-between"><span className="text-xs text-muted-foreground">{filteredProjects.length} projects</span></div>
              {error && <div role="alert" className="mb-4 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div>}
              {loading ? <div className="space-y-2">{[1,2,3,4].map((item) => <div key={item} className="h-16 animate-pulse rounded-lg bg-muted/50" />)}</div> : filteredProjects.length ? (
                <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">{filteredProjects.map((project) => {
                  const list = tasks.filter((task) => task.project_id === project.id)
                  const done = list.filter((task) => task.status === "done").length
                  const pct = list.length ? Math.round(done / list.length * 100) : 0
                  return <button key={project.id} onClick={() => setSelectedProjectId(project.id)} className="group min-w-0 rounded-2xl border border-border/60 bg-card p-4 text-left transition-all hover:border-primary/25 hover:bg-muted/10 hover:shadow-md sm:p-5">
                    <div className="mb-5 flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-semibold" style={{color:project.color,backgroundColor:project.color+"16"}}>{project.name.slice(0,1).toUpperCase()}</span>
                        <div className="min-w-0"><h3 className="truncate text-sm font-semibold tracking-tight">{project.name}</h3><p className="mt-1 text-[11px] text-muted-foreground">{statusLabel(project.status)}</p></div>
                      </div>
                      <span className={cn("shrink-0 rounded-full px-2 py-1 text-[10px] font-medium capitalize",priorityClass[project.priority])}>{project.priority}</span>
                    </div>
                    <p className="mb-5 line-clamp-2 min-h-9 text-xs leading-5 text-muted-foreground">{project.description || "No description added yet."}</p>
                    <div className="mb-2 flex items-end justify-between"><div><span className="text-xl font-semibold tabular-nums">{pct}%</span><span className="ml-1 text-[10px] text-muted-foreground">complete</span></div><span className="text-[11px] text-muted-foreground">{done}/{list.length} tasks</span></div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full transition-all" style={{width:pct+"%",backgroundColor:project.color}}/></div>
                    <div className="mt-4 flex items-center justify-between text-[10px] text-muted-foreground"><span>{list.length-done} remaining</span><span className="inline-flex items-center gap-1"><CalendarDays className="h-3 w-3"/>{prettyDate(project.due_date)}</span></div>
                  </button>
                })}</div>
              ) : <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border/70 px-5 text-center"><FolderKanban className="h-8 w-8 text-muted-foreground/60" /><h2 className="mt-3 text-sm font-semibold">{projects.length ? "No matching projects" : "Create your first project"}</h2><p className="mt-1 max-w-sm text-xs text-muted-foreground">{projects.length ? "Try another search or choose a different view." : "Start by adding a project to organise work, tasks and deadlines."}</p>{projects.length === 0 && <Button className="mt-4" size="sm" onClick={openCreate} disabled={readOnly}><Plus className="mr-2 h-4 w-4" />Create project</Button>}</div>}
            </main>
          </div>
        </div>
      )}
      {error && selectedProject && <div role="alert" className="mx-auto max-w-[1500px] px-7 pb-5 text-sm text-destructive">{error}</div>}
    </div>
  )
}
