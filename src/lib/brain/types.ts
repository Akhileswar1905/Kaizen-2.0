import type { ActiveView } from "@/lib/workspace"

export type AreaId =
  | "habits"
  | "tasks"
  | "notes"
  | "projects"
  | "finance"
  | "learning"
  | "journal"
  | "calendar"
  | "pages"

export type NodeKind =
  | "core"
  | "area"
  | "habit"
  | "todo"
  | "note"
  | "folder"
  | "tag"
  | "project"
  | "task"
  | "category"
  | "learning"
  | "entry"
  | "event"
  | "page"

export type AreaDef = {
  id: AreaId
  label: string
  color: string
  /** The page that owns this area's data. */
  view: ActiveView | null
}

export type BrainNode = {
  id: string
  kind: NodeKind
  area: AreaId | null
  label: string
  subtitle?: string
  /** 0..1, how visually prominent the node is. */
  weight: number
  /** Needs attention (overdue, neglected...). */
  alert?: boolean
  /** Page that opens this item. */
  view?: ActiveView
  /** Number of connections; filled in after the edges are known. */
  degree: number
  /** Radius used for rendering and collision. */
  radius: number
  x: number
  y: number
  z: number
}

export type BrainEdge = {
  source: string
  target: string
  /** "tree" is structure (folder → note); "link" is a meaningful connection. */
  kind: "tree" | "link"
}

export type Insight = {
  id: string
  tone: "warn" | "info" | "good"
  text: string
  nodeId?: string
}

export type BrainGraph = {
  nodes: BrainNode[]
  edges: BrainEdge[]
  insights: Insight[]
  counts: Partial<Record<AreaId, number>>
}

/** Raw rows the graph is built from. Everything is optional-safe. */
export type BrainData = {
  habits: {
    id: string
    title: string
    is_archived: boolean
    created_at?: string
  }[]
  habitLogs: { habit_id: string; log_date: string; is_completed: boolean }[]
  todos: { id: string; title: string; completed: boolean; date: string }[]
  notes: {
    id: string
    title: string
    content: string
    tag: string | null
    folder_id: string | null
    created_at: string
  }[]
  folders: { id: string; name: string }[]
  projects: {
    id: string
    name: string
    status: string
    due_date: string | null
    custom_page_id: string | null
  }[]
  projectTasks: {
    id: string
    project_id: string
    title: string
    status: string
    due_date: string | null
  }[]
  expenses: {
    id: string
    title: string
    amount: number
    category: string | null
    type: string
    date: string
  }[]
  learningItems: {
    id: string
    category: string
    title: string
    is_completed: boolean
  }[]
  journals: { entry_date: string; content: string | null }[]
  blocks: {
    id: string
    title: string
    block_date: string
    category: string | null
  }[]
  pages: { id: string; title: string; kind: string }[]
}

export const EMPTY_BRAIN_DATA: BrainData = {
  habits: [],
  habitLogs: [],
  todos: [],
  notes: [],
  folders: [],
  projects: [],
  projectTasks: [],
  expenses: [],
  learningItems: [],
  journals: [],
  blocks: [],
  pages: [],
}
