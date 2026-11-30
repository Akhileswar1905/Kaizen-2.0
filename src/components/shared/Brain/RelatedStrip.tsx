import { useEffect, useMemo, useState } from "react"
import {
  BookOpen,
  ChevronDown,
  FileText,
  FolderKanban,
  GraduationCap,
  Link2,
  ListChecks,
  Receipt,
  Repeat,
  SquareCheck,
  StickyNote,
  type LucideIcon,
} from "lucide-react"
import { useSecondBrain } from "@/hooks/useSecondBrain"
import { useBrainIndex } from "@/hooks/useBrainIndex"
import { openBrainItem, type BrainItem, type BrainItemKind } from "@/lib/brain/items"
import { findRelated } from "@/lib/brain/related"
import { cn } from "@/lib/utils"

/**
 * What a host passes: which item it is showing, plus whatever it already has
 * in hand (the title and text it is displaying right now, which may be newer
 * than the saved copy in the index). Everything else comes from the index.
 */
export type RelatedTarget = Pick<BrainItem, "kind" | "ref"> &
  Partial<Pick<BrainItem, "title" | "body" | "tags" | "parentRef" | "view">>

const KIND_ICON: Record<BrainItemKind, LucideIcon> = {
  note: StickyNote,
  page: FileText,
  project: FolderKanban,
  task: ListChecks,
  todo: SquareCheck,
  journal: BookOpen,
  habit: Repeat,
  expense: Receipt,
  learning: GraduationCap,
}

const KIND_LABEL: Record<BrainItemKind, string> = {
  note: "Note",
  page: "Page",
  project: "Project",
  task: "Task",
  todo: "To-do",
  journal: "Journal",
  habit: "Habit",
  expense: "Expense",
  learning: "Learning",
}

const STORAGE_KEY = "kaizen:related-collapsed"
const DEBOUNCE_MS = 600

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

function writeCollapsed(value: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, value ? "1" : "0")
  } catch {
    // Remembering the state is a nicety; ignore blocked storage.
  }
}

interface Live {
  id: string
  title?: string
  body?: string
}

function RelatedStripBody({
  target,
  className,
}: {
  target: RelatedTarget
  className?: string
}) {
  const { items, loading } = useBrainIndex()
  const [collapsed, setCollapsed] = useState(readCollapsed)

  const id = `${target.kind}:${target.ref}`
  const live: Live = { id, title: target.title, body: target.body }

  // Typing in an editor changes title/body on every keystroke; only recompute
  // once it settles. A different target takes effect immediately.
  const [settled, setSettled] = useState<Live>(live)
  useEffect(() => {
    const timer = window.setTimeout(
      () => setSettled({ id, title: target.title, body: target.body }),
      DEBOUNCE_MS
    )
    return () => window.clearTimeout(timer)
  }, [id, target.title, target.body])
  const current = settled.id === id ? settled : live

  const indexed = useMemo(() => items.find((item) => item.id === id), [items, id])
  const { kind, ref, tags, parentRef, view } = target

  const matches = useMemo(() => {
    if (loading || items.length === 0) return []
    const base: BrainItem = indexed ?? {
      id,
      kind,
      ref,
      title: "",
      body: "",
      tags: tags ?? [],
      view: view ?? "dashboard",
      parentRef,
    }
    return findRelated(
      {
        ...base,
        title: current.title ?? base.title,
        body: current.body ?? base.body,
        tags: tags ?? base.tags,
        parentRef: parentRef ?? base.parentRef,
      },
      items
    )
  }, [loading, items, indexed, id, kind, ref, tags, parentRef, view, current.title, current.body])

  if (matches.length === 0) return null

  const toggle = () => {
    setCollapsed(!collapsed)
    writeCollapsed(!collapsed)
  }
  const listId = `related-${id.replace(/[^a-zA-Z0-9_-]/g, "-")}`

  return (
    <section
      aria-label="Related items"
      className={cn("rounded-xl border border-border/70 bg-card/40", className)}
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={!collapsed}
        aria-controls={listId}
        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <Link2 className="h-3.5 w-3.5" aria-hidden />
        <span>Related</span>
        <span className="font-normal tabular-nums">{matches.length}</span>
        <ChevronDown
          className={cn(
            "ml-auto h-3.5 w-3.5 transition-transform",
            collapsed && "-rotate-90"
          )}
          aria-hidden
        />
      </button>
      {!collapsed && (
        <ul id={listId} className="grid gap-1 px-1.5 pb-1.5 sm:grid-cols-2">
          {matches.map(({ item, reason }) => {
            const Icon = KIND_ICON[item.kind]
            return (
              <li key={item.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() =>
                    openBrainItem({ kind: item.kind, ref: item.ref, view: item.view })
                  }
                  className="flex w-full min-w-0 items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Icon
                    className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm leading-5 font-semibold text-foreground">
                      {item.title.trim() || "Untitled"}
                    </span>
                    <span className="block truncate text-[11px] leading-4 text-muted-foreground">
                      {KIND_LABEL[item.kind]} · {reason}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/**
 * Related items for the note/project/page being viewed. Renders nothing when
 * the Second Brain is off, still loading, or nothing relates, so it only ever
 * appears as a free bonus.
 */
export function RelatedStrip({
  target,
  className,
}: {
  target: RelatedTarget
  className?: string
}) {
  const { enabled } = useSecondBrain()
  // The index is only requested while enabled: the body (and its hook) isn't mounted otherwise.
  if (!enabled) return null
  return <RelatedStripBody target={target} className={className} />
}
