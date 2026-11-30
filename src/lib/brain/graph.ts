import { addDays, format, parseISO, subDays } from "date-fns"
import { customViewId, type ActiveView } from "@/lib/workspace"
import type {
  AreaDef,
  AreaId,
  BrainData,
  BrainEdge,
  BrainGraph,
  BrainNode,
  Insight,
  NodeKind,
} from "./types"

export const AREAS: Record<AreaId, AreaDef> = {
  habits: { id: "habits", label: "Habits", color: "#4ade80", view: "habits" },
  tasks: { id: "tasks", label: "Tasks", color: "#38bdf8", view: "planner" },
  notes: { id: "notes", label: "Notes", color: "#fbbf24", view: "notes" },
  projects: { id: "projects", label: "Projects", color: "#a78bfa", view: null },
  finance: {
    id: "finance",
    label: "Finance",
    color: "#2dd4bf",
    view: "finance",
  },
  learning: {
    id: "learning",
    label: "Learning",
    color: "#fb923c",
    view: "learning-checklist",
  },
  journal: {
    id: "journal",
    label: "Journal",
    color: "#f472b6",
    view: "journal",
  },
  calendar: {
    id: "calendar",
    label: "Calendar",
    color: "#818cf8",
    view: "calendar",
  },
  pages: { id: "pages", label: "My pages", color: "#94a3b8", view: null },
}

export const AREA_ORDER = Object.keys(AREAS) as AreaId[]
export const CORE_ID = "core"
export const hubId = (area: AreaId) => `area:${area}`

type Options = {
  /** yyyy-MM-dd for "today"; passed in so the graph is deterministic. */
  today: string
  formatMoney: (amount: number) => string
}

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n))
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`
const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export function stripHtml(html: string | null | undefined): string {
  return (html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
}

export function nodeRadius(
  kind: NodeKind,
  weight: number,
  degree: number
): number {
  switch (kind) {
    case "core":
      return 4.5
    case "area":
      return 3
    case "folder":
      return 1.8
    case "project":
      return 2.4
    case "category":
      return 2
    case "tag":
      return 1.2
    default:
      return 0.75 + weight * 0.9 + Math.min(degree, 8) * 0.1
  }
}

type NewNode = Omit<BrainNode, "degree" | "radius" | "x" | "y" | "z">

/**
 * Turns the user's rows into a graph: one core, a hub per area, the items
 * inside each area, and links between items that mention each other
 * (a note that names a habit, a task that names a project, ...).
 */
export function buildGraph(
  data: BrainData,
  { today, formatMoney }: Options
): BrainGraph {
  const nodes = new Map<string, BrainNode>()
  const edges: BrainEdge[] = []
  const edgeKeys = new Set<string>()
  const counts: Partial<Record<AreaId, number>> = {}
  const insights: Insight[] = []

  const todayDate = parseISO(today)
  const dayAgo = (n: number) => format(subDays(todayDate, n), "yyyy-MM-dd")
  const dayAhead = (n: number) => format(addDays(todayDate, n), "yyyy-MM-dd")

  const addNode = (node: NewNode) => {
    if (nodes.has(node.id)) return
    nodes.set(node.id, { ...node, degree: 0, radius: 1, x: 0, y: 0, z: 0 })
    if (node.area && node.kind !== "area")
      counts[node.area] = (counts[node.area] ?? 0) + 1
  }

  const link = (a: string, b: string, kind: BrainEdge["kind"]) => {
    if (a === b) return
    const first = nodes.get(a)
    const second = nodes.get(b)
    if (!first || !second) return
    const key = a < b ? `${a}|${b}` : `${b}|${a}`
    if (edgeKeys.has(key)) return
    edgeKeys.add(key)
    edges.push({ source: a, target: b, kind })
    first.degree += 1
    second.degree += 1
  }

  addNode({ id: CORE_ID, kind: "core", area: null, label: "Kaizen", weight: 1 })

  const ensureHub = (area: AreaId) => {
    const id = hubId(area)
    if (!nodes.has(id)) {
      addNode({
        id,
        kind: "area",
        area,
        label: AREAS[area].label,
        weight: 1,
        view: AREAS[area].view ?? undefined,
      })
      link(CORE_ID, id, "tree")
    }
    return id
  }

  // --- Habits ------------------------------------------------------------
  const completedByHabit = new Map<string, Set<string>>()
  for (const log of data.habitLogs) {
    if (!log.is_completed) continue
    const set = completedByHabit.get(log.habit_id) ?? new Set<string>()
    set.add(log.log_date)
    completedByHabit.set(log.habit_id, set)
  }
  const neglected: BrainNode[] = []
  let bestStreak: { node: BrainNode; days: number } | null = null
  for (const habit of data.habits.filter((h) => !h.is_archived)) {
    const done = completedByHabit.get(habit.id) ?? new Set<string>()
    let done30 = 0
    for (let i = 0; i < 30; i++) if (done.has(dayAgo(i))) done30++
    let streak = 0
    for (let i = done.has(dayAgo(0)) ? 0 : 1; done.has(dayAgo(i)); i++) streak++
    let doneLast7 = false
    for (let i = 0; i < 7; i++) if (done.has(dayAgo(i))) doneLast7 = true

    const id = `habit:${habit.id}`
    addNode({
      id,
      kind: "habit",
      area: "habits",
      label: habit.title,
      subtitle: `${done30}/30 days · ${plural(streak, "day")} streak`,
      weight: clamp(done30 / 30, 0.15, 1),
      alert: !doneLast7,
      view: "habits",
    })
    link(ensureHub("habits"), id, "tree")
    const node = nodes.get(id)!
    if (!doneLast7) neglected.push(node)
    if (streak >= 3 && (!bestStreak || streak > bestStreak.days))
      bestStreak = { node, days: streak }
  }

  // --- Tasks -------------------------------------------------------------
  const overdue: BrainNode[] = []
  const windowStart = dayAgo(14)
  const windowEnd = dayAhead(14)
  const todos = data.todos
    .filter((t) => t.date >= windowStart && t.date <= windowEnd)
    .sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1
      return a.date < b.date ? 1 : -1
    })
    .slice(0, 100)
  for (const todo of todos) {
    const isOverdue = !todo.completed && todo.date < today
    const id = `todo:${todo.id}`
    addNode({
      id,
      kind: "todo",
      area: "tasks",
      label: todo.title,
      subtitle: `${todo.completed ? "Done" : isOverdue ? "Overdue" : "Open"} · ${todo.date}`,
      weight: todo.completed ? 0.25 : isOverdue ? 0.9 : 0.6,
      alert: isOverdue,
      view: "planner",
    })
    link(ensureHub("tasks"), id, "tree")
    if (isOverdue) overdue.push(nodes.get(id)!)
  }

  // --- Notes -------------------------------------------------------------
  const folderById = new Map(data.folders.map((f) => [f.id, f]))
  const noteText = new Map<string, string>()
  const notes = [...data.notes]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, 150)
  for (const note of notes) {
    const id = `note:${note.id}`
    const body = stripHtml(note.content)
    addNode({
      id,
      kind: "note",
      area: "notes",
      label: note.title || "Untitled note",
      subtitle: body.slice(0, 90) || undefined,
      weight: clamp(Math.log10(body.length + 10) / 4, 0.2, 1),
      view: "notes",
    })
    noteText.set(id, `${note.title} ${body.slice(0, 1500)}`)

    const folder = note.folder_id ? folderById.get(note.folder_id) : undefined
    if (folder) {
      const folderNodeId = `folder:${folder.id}`
      addNode({
        id: folderNodeId,
        kind: "folder",
        area: "notes",
        label: folder.name,
        weight: 0.5,
        view: "notes",
      })
      link(ensureHub("notes"), folderNodeId, "tree")
      link(folderNodeId, id, "tree")
    } else {
      link(ensureHub("notes"), id, "tree")
    }

    const tag = note.tag?.trim()
    if (tag) {
      const tagId = `tag:${tag.toLowerCase()}`
      addNode({
        id: tagId,
        kind: "tag",
        area: "notes",
        label: `#${tag}`,
        weight: 0.4,
        view: "notes",
      })
      link(ensureHub("notes"), tagId, "tree")
      link(tagId, id, "link")
    }
  }

  // --- Projects ----------------------------------------------------------
  const tasksByProject = new Map<string, BrainData["projectTasks"]>()
  for (const task of data.projectTasks) {
    const list = tasksByProject.get(task.project_id) ?? []
    list.push(task)
    tasksByProject.set(task.project_id, list)
  }
  let projectTaskBudget = 200
  for (const project of data.projects) {
    const tasks = tasksByProject.get(project.id) ?? []
    const done = tasks.filter((t) => t.status === "done").length
    const late =
      !!project.due_date &&
      project.due_date < today &&
      project.status !== "completed"
    const view: ActiveView | undefined = project.custom_page_id
      ? customViewId(project.custom_page_id)
      : undefined
    const projectNodeId = `project:${project.id}`
    addNode({
      id: projectNodeId,
      kind: "project",
      area: "projects",
      label: project.name,
      subtitle: `${project.status.replace("_", " ")} · ${done}/${tasks.length} tasks`,
      weight: clamp(
        0.4 + (tasks.length ? done / tasks.length : 0) * 0.6,
        0.3,
        1
      ),
      alert: late,
      view,
    })
    link(ensureHub("projects"), projectNodeId, "tree")
    if (late) overdue.push(nodes.get(projectNodeId)!)

    for (const task of tasks) {
      if (projectTaskBudget <= 0) break
      projectTaskBudget--
      const isDone = task.status === "done"
      const taskLate = !isDone && !!task.due_date && task.due_date < today
      const taskId = `task:${task.id}`
      addNode({
        id: taskId,
        kind: "task",
        area: "projects",
        label: task.title,
        subtitle: `${task.status.replace("_", " ")}${task.due_date ? ` · due ${task.due_date}` : ""}`,
        weight: isDone ? 0.2 : task.status === "in_progress" ? 0.7 : 0.45,
        alert: taskLate,
        view,
      })
      link(projectNodeId, taskId, "tree")
      if (taskLate) overdue.push(nodes.get(taskId)!)
    }
  }

  // --- Finance -----------------------------------------------------------
  const financeFrom = dayAgo(90)
  const byCategory = new Map<string, { total: number; count: number }>()
  let income = 0
  for (const row of data.expenses) {
    if (row.date < financeFrom) continue
    const amount = Number(row.amount) || 0
    if (row.type === "income") {
      income += amount
      continue
    }
    const key = row.category?.trim() || "Uncategorized"
    const entry = byCategory.get(key) ?? { total: 0, count: 0 }
    entry.total += amount
    entry.count += 1
    byCategory.set(key, entry)
  }
  const maxSpend = Math.max(1, ...[...byCategory.values()].map((c) => c.total))
  for (const [category, entry] of byCategory) {
    const id = `spend:${category.toLowerCase()}`
    addNode({
      id,
      kind: "category",
      area: "finance",
      label: category,
      subtitle: `${formatMoney(entry.total)} · ${plural(entry.count, "expense")} (90 days)`,
      weight: clamp(Math.sqrt(entry.total / maxSpend), 0.2, 1),
      view: "finance",
    })
    link(ensureHub("finance"), id, "tree")
  }
  if (income > 0) {
    addNode({
      id: "income",
      kind: "category",
      area: "finance",
      label: "Income",
      subtitle: `${formatMoney(income)} (90 days)`,
      weight: 0.8,
      view: "finance",
    })
    link(ensureHub("finance"), "income", "tree")
  }

  // --- Learning ----------------------------------------------------------
  const byLearning = new Map<string, BrainData["learningItems"]>()
  for (const item of data.learningItems) {
    const key = item.category?.trim() || "General"
    const list = byLearning.get(key) ?? []
    list.push(item)
    byLearning.set(key, list)
  }
  let learningBudget = 150
  for (const [category, items] of byLearning) {
    const done = items.filter((i) => i.is_completed).length
    const categoryId = `learn:${category.toLowerCase()}`
    addNode({
      id: categoryId,
      kind: "category",
      area: "learning",
      label: category,
      subtitle: `${done}/${items.length} done`,
      weight: clamp(0.3 + items.length / 30, 0.3, 1),
      view: "learning-checklist",
    })
    link(ensureHub("learning"), categoryId, "tree")
    for (const item of items) {
      if (learningBudget <= 0) break
      learningBudget--
      const itemId = `learning:${item.id}`
      addNode({
        id: itemId,
        kind: "learning",
        area: "learning",
        label: item.title,
        subtitle: item.is_completed ? "Done" : "To learn",
        weight: item.is_completed ? 0.2 : 0.5,
        view: "learning-checklist",
      })
      link(categoryId, itemId, "tree")
    }
  }

  // --- Journal -----------------------------------------------------------
  const entries = [...data.journals]
    .sort((a, b) => (a.entry_date < b.entry_date ? 1 : -1))
    .slice(0, 30)
    .reverse()
  const entryText = new Map<string, string>()
  let previousEntry: string | null = null
  for (const entry of entries) {
    const text = stripHtml(entry.content)
    const id = `entry:${entry.entry_date}`
    addNode({
      id,
      kind: "entry",
      area: "journal",
      label: format(parseISO(entry.entry_date), "MMM d"),
      subtitle: text.slice(0, 90) || "Empty entry",
      weight: clamp(Math.log10(text.length + 10) / 4, 0.2, 1),
      view: "journal",
    })
    entryText.set(id, text.slice(0, 1500))
    link(ensureHub("journal"), id, "tree")
    if (previousEntry) link(previousEntry, id, "link")
    previousEntry = id
  }

  // --- Calendar ----------------------------------------------------------
  const blockFrom = dayAgo(7)
  const blockTo = dayAhead(14)
  let upcoming = 0
  const blocks = data.blocks
    .filter((b) => b.block_date >= blockFrom && b.block_date <= blockTo)
    .sort((a, b) => (a.block_date < b.block_date ? -1 : 1))
    .slice(0, 60)
  for (const block of blocks) {
    const id = `event:${block.id}`
    const soon = block.block_date >= today && block.block_date <= dayAhead(3)
    if (soon) upcoming++
    addNode({
      id,
      kind: "event",
      area: "calendar",
      label: block.title,
      subtitle: `${block.block_date}${block.category ? ` · ${block.category}` : ""}`,
      weight: soon ? 0.7 : 0.35,
      view: "calendar",
    })
    link(ensureHub("calendar"), id, "tree")
  }

  // --- Custom pages ------------------------------------------------------
  for (const page of data.pages) {
    const id = `page:${page.id}`
    addNode({
      id,
      kind: "page",
      area: "pages",
      label: page.title,
      subtitle: page.kind,
      weight: 0.5,
      view: customViewId(page.id),
    })
    link(ensureHub("pages"), id, "tree")
  }

  // --- Cross-links: an item that mentions a habit / project / topic / page --
  type Target = { id: string; area: AreaId; pattern: RegExp }
  const targets: Target[] = []
  const addTarget = (id: string, area: AreaId, name: string) => {
    const clean = name.trim()
    if (clean.length < 4 || !nodes.has(id)) return
    targets.push({
      id,
      area,
      pattern: new RegExp(
        `(^|[^a-z0-9])${escapeRegExp(clean)}($|[^a-z0-9])`,
        "i"
      ),
    })
  }
  for (const h of data.habits) addTarget(`habit:${h.id}`, "habits", h.title)
  for (const p of data.projects)
    addTarget(`project:${p.id}`, "projects", p.name)
  for (const page of data.pages)
    addTarget(`page:${page.id}`, "pages", page.title)
  for (const category of byLearning.keys())
    addTarget(`learn:${category.toLowerCase()}`, "learning", category)

  if (targets.length) {
    let budget = 300
    for (const node of [...nodes.values()]) {
      if (budget <= 0) break
      let text: string | undefined
      if (node.kind === "note") text = noteText.get(node.id)
      else if (node.kind === "entry") text = entryText.get(node.id)
      else if (["todo", "event", "task", "learning"].includes(node.kind))
        text = node.label
      if (!text) continue
      let made = 0
      for (const target of targets) {
        if (made >= 3 || budget <= 0) break
        if (target.area === node.area || !target.pattern.test(text)) continue
        const before = edges.length
        link(node.id, target.id, "link")
        if (edges.length > before) {
          made++
          budget--
        }
      }
    }
  }

  // --- Labels, sizes and insights -------------------------------------------
  const hubCount = [...nodes.values()].filter((n) => n.kind === "area").length
  for (const area of AREA_ORDER) {
    const hub = nodes.get(hubId(area))
    if (hub) hub.subtitle = plural(counts[area] ?? 0, "item")
  }
  const core = nodes.get(CORE_ID)!
  core.subtitle = `${plural(nodes.size - 1 - hubCount, "item")} in ${plural(hubCount, "area")}`
  for (const node of nodes.values())
    node.radius = nodeRadius(node.kind, node.weight, node.degree)

  if (overdue.length)
    insights.push({
      id: "overdue",
      tone: "warn",
      text: `${plural(overdue.length, "item")} overdue`,
      nodeId: overdue[0].id,
    })
  if (neglected.length)
    insights.push({
      id: "neglected",
      tone: "warn",
      text:
        neglected.length === 1
          ? `"${neglected[0].label}" hasn't been checked in 7 days`
          : `${neglected.length} habits haven't been checked in 7 days`,
      nodeId: neglected[0].id,
    })
  if (upcoming)
    insights.push({
      id: "upcoming",
      tone: "info",
      text: `${plural(upcoming, "event")} in the next 3 days`,
    })
  const streak = bestStreak as { node: BrainNode; days: number } | null
  if (streak)
    insights.push({
      id: "streak",
      tone: "good",
      text: `"${streak.node.label}" is on a ${streak.days}-day streak`,
      nodeId: streak.node.id,
    })
  const connected = [...nodes.values()]
    .filter(
      (n) =>
        ["note", "project", "habit", "category", "page", "entry"].includes(
          n.kind
        ) && n.degree >= 3
    )
    .sort((a, b) => b.degree - a.degree)[0]
  if (connected)
    insights.push({
      id: "connected",
      tone: "info",
      text: `"${connected.label}" is your most connected idea (${connected.degree} links)`,
      nodeId: connected.id,
    })

  return { nodes: [...nodes.values()], edges, insights, counts }
}
