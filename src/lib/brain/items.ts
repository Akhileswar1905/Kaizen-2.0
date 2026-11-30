import type { ActiveView } from "@/lib/workspace"

/**
 * The shared shape the Second Brain features (search, related items, pulse)
 * agree on: one flat list of "things the user has", each able to say where it
 * lives, so any of them can be opened from anywhere.
 */
export type BrainItemKind =
  | "note"
  | "page"
  | "project"
  | "task"
  | "todo"
  | "journal"
  | "habit"
  | "expense"
  | "learning"

export interface BrainItem {
  /** Unique across kinds, e.g. "note:123". */
  id: string
  kind: BrainItemKind
  /** The row id inside its own table (note id, project id, custom page id...). */
  ref: string
  title: string
  /** Searchable text (plain, already stripped of markup, may be long). */
  body: string
  /** Tags/category/folder names, lower-cased words. */
  tags: string[]
  /** ISO date or timestamp the item was last touched/created, when known. */
  date?: string
  /** The page that owns it. */
  view: ActiveView
  /** The project or note folder it belongs to, when it has one (for linking siblings). */
  parentRef?: string
}

export const BRAIN_OPEN_EVENT = "kaizen:brain-open"

export type BrainOpenTarget = Pick<BrainItem, "kind" | "ref" | "view">

/** The item the user asked to open, waiting for its page to mount and pick it up. */
let pending: BrainOpenTarget | null = null

/**
 * Open an item from anywhere. Switches to the item's page (Kaizen.tsx listens
 * for the event) and leaves the target for that page to consume.
 */
export function openBrainItem(target: BrainOpenTarget): void {
  pending = target
  window.dispatchEvent(new CustomEvent<BrainOpenTarget>(BRAIN_OPEN_EVENT, { detail: target }))
}

/**
 * A page calls this on mount (and when BRAIN_OPEN_EVENT fires while it is
 * already open). Returns the row id to focus, once, or null if nothing was
 * requested for this kind.
 */
export function consumePendingOpen(kind: BrainItemKind): string | null {
  if (!pending || pending.kind !== kind) return null
  const { ref } = pending
  pending = null
  return ref
}
