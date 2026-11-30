import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react"
import {
  BookOpen,
  FolderKanban,
  FileText,
  GraduationCap,
  Home,
  ListTodo,
  Network,
  Plus,
  Search,
  Settings,
  SquareCheck,
  StickyNote,
  Target,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { useBrainIndex } from "@/hooks/useBrainIndex"
import { useWorkspace } from "@/contexts/WorkspaceContext"
import { cn } from "@/lib/utils"
import { openBrainItem, type BrainItem, type BrainItemKind } from "@/lib/brain/items"
import {
  recentItems,
  scoreText,
  searchItems,
  snippet,
  highlight,
  tokenize,
  type Segment,
} from "@/lib/brain/search"
import { resolveIcon, type ActiveView } from "@/lib/workspace"

const KIND_META: Record<BrainItemKind, { label: string; icon: LucideIcon }> = {
  note: { label: "Note", icon: StickyNote },
  page: { label: "Page", icon: FileText },
  project: { label: "Project", icon: FolderKanban },
  task: { label: "Project task", icon: SquareCheck },
  todo: { label: "To-do", icon: ListTodo },
  journal: { label: "Journal", icon: BookOpen },
  habit: { label: "Habit", icon: Target },
  expense: { label: "Expense", icon: Wallet },
  learning: { label: "Learning", icon: GraduationCap },
}

const MAX_ACTIONS_WHEN_SEARCHING = 5
const MAX_RECENT = 6

interface PaletteAction {
  id: string
  label: string
  /** Extra words that should find this action. */
  keywords: string
  icon: LucideIcon
  hint?: string
  run: () => void
}

type Entry =
  | { type: "action"; key: string; action: PaletteAction }
  | {
      type: "item"
      key: string
      item: BrainItem
      title: Segment[]
      detail: Segment[]
    }

interface Group {
  id: string
  label: string
  entries: Entry[]
}

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onNavigate: (view: ActiveView) => void
  onOpenSettings: () => void
  onOpenCircles: () => void
  onCapture: () => void
  onExplore: () => void
}

/** Search everything and jump to pages (Ctrl/Cmd+K). */
export function CommandPalette({ open, onOpenChange, ...actions }: CommandPaletteProps) {
  // Set when something was chosen, so focus isn't pulled back to the old
  // element while the next dialog or page is taking over.
  const chosen = useRef(false)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) chosen.current = false
        onOpenChange(next)
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          if (chosen.current) event.preventDefault()
        }}
        className="top-[max(0.75rem,6vh)] max-w-[calc(100%-1rem)] translate-y-0 gap-0 overflow-hidden rounded-2xl border border-border/70 bg-popover p-0 shadow-2xl ring-0 sm:top-[12vh] sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Search everything</DialogTitle>
        <PaletteBody
          {...actions}
          close={(didChoose) => {
            chosen.current = didChoose
            onOpenChange(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function PaletteBody({
  close,
  onNavigate,
  onOpenSettings,
  onOpenCircles,
  onCapture,
  onExplore,
}: Omit<CommandPaletteProps, "open" | "onOpenChange"> & {
  close: (didChoose: boolean) => void
}) {
  const { items, loading } = useBrainIndex()
  const { visiblePages } = useWorkspace()
  const uid = useId()
  const listId = `${uid}-list`
  const optionId = (index: number) => `${uid}-opt-${index}`

  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const deferred = useDeferredValue(query)
  const listRef = useRef<HTMLDivElement>(null)

  const allActions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [
      {
        id: "capture",
        label: "New quick capture",
        keywords: "add task note inbox write jot",
        icon: Plus,
        hint: "C",
        run: onCapture,
      },
      {
        id: "explore",
        label: "Explore graph",
        keywords: "second brain map connections",
        icon: Network,
        run: onExplore,
      },
      {
        id: "settings",
        label: "Open settings",
        keywords: "preferences pages dashboard account",
        icon: Settings,
        run: onOpenSettings,
      },
      {
        id: "circles",
        label: "Open Circles",
        keywords: "friends share group",
        icon: Users,
        run: onOpenCircles,
      },
      {
        id: "go:dashboard",
        label: "Go to Dashboard",
        keywords: "home overview",
        icon: Home,
        run: () => onNavigate("dashboard"),
      },
    ]
    for (const page of visiblePages) {
      list.push({
        id: `go:${page.id}`,
        label: `Go to ${page.label}`,
        keywords: page.description,
        icon: resolveIcon(page.icon),
        run: () => onNavigate(page.id),
      })
    }
    return list
  }, [visiblePages, onCapture, onExplore, onOpenSettings, onOpenCircles, onNavigate])

  const terms = useMemo(() => tokenize(deferred), [deferred])

  const groups = useMemo<Group[]>(() => {
    const actionEntry = (action: PaletteAction): Entry => ({
      type: "action",
      key: `a:${action.id}`,
      action,
    })

    if (!terms.length) {
      const recent = recentItems(items, MAX_RECENT)
      const result: Group[] = []
      if (recent.length) {
        result.push({
          id: "recent",
          label: "Recent",
          entries: recent.map(
            (item): Entry => ({
              type: "item",
              key: `i:${item.id}`,
              item,
              title: [{ text: item.title, match: false }],
              detail: snippet(item.body, []),
            })
          ),
        })
      }
      result.push({
        id: "actions",
        label: "Actions",
        entries: allActions.map(actionEntry),
      })
      return result
    }

    const matchedActions = allActions
      .map((action, index) => ({
        action,
        index,
        score: scoreText(`${action.label} ${action.keywords}`, terms),
      }))
      .filter((entry): entry is { action: PaletteAction; index: number; score: number } => entry.score !== null)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, MAX_ACTIONS_WHEN_SEARCHING)

    const hits = searchItems(items, deferred)
    const result: Group[] = []
    if (matchedActions.length) {
      result.push({
        id: "actions",
        label: "Actions",
        entries: matchedActions.map(({ action }) => actionEntry(action)),
      })
    }
    if (hits.length) {
      result.push({
        id: "results",
        label: "Items",
        entries: hits.map(
          ({ item, bodyMatched }): Entry => ({
            type: "item",
            key: `i:${item.id}`,
            item,
            title: highlight(item.title, terms),
            detail: bodyMatched
              ? snippet(item.body, terms)
              : item.tags.length
                ? [{ text: item.tags.join(" · "), match: false }]
                : snippet(item.body, []),
          })
        ),
      })
    }
    return result
  }, [terms, deferred, items, allActions])

  const flat = useMemo(() => groups.flatMap((group) => group.entries), [groups])
  const activeIndex = flat.length ? Math.min(active, flat.length - 1) : -1

  useEffect(() => {
    if (activeIndex < 0) return
    listRef.current
      ?.querySelector<HTMLElement>(`[id="${uid}-opt-${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [activeIndex, uid])

  const choose = (entry: Entry | undefined) => {
    if (!entry) return
    close(true)
    if (entry.type === "action") {
      entry.action.run()
    } else {
      const { kind, ref, view } = entry.item
      openBrainItem({ kind, ref, view })
    }
  }

  const move = (to: number) => {
    if (!flat.length) return
    setActive(((to % flat.length) + flat.length) % flat.length)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault()
        move(activeIndex + 1)
        break
      case "ArrowUp":
        event.preventDefault()
        move(activeIndex - 1)
        break
      case "PageDown":
        event.preventDefault()
        move(Math.min(flat.length - 1, activeIndex + 6))
        break
      case "PageUp":
        event.preventDefault()
        move(Math.max(0, activeIndex - 6))
        break
      case "Home":
        event.preventDefault()
        move(0)
        break
      case "End":
        event.preventDefault()
        move(flat.length - 1)
        break
      case "Enter":
        event.preventDefault()
        choose(flat[activeIndex])
        break
      case "Tab":
        // The palette is one control: Tab must not wander out of it.
        event.preventDefault()
        break
    }
  }

  const showEmpty = terms.length > 0 && !flat.some((entry) => entry.type === "item")
  let runningIndex = 0

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 border-b border-border/70 px-3.5">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-label="Search everything"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          placeholder="Search notes, tasks, pages, habits…"
          className="h-12 min-w-0 flex-1 rounded-none border-0 bg-transparent text-base shadow-none! outline-none focus-visible:shadow-none! placeholder:text-muted-foreground"
        />
        <button
          type="button"
          onClick={() => close(false)}
          aria-label="Close search"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:hidden"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
        <kbd className="hidden shrink-0 rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground sm:inline">
          Esc
        </kbd>
      </div>

      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label="Results"
        className="max-h-[min(55dvh,26rem)] overflow-y-auto overscroll-contain p-1.5"
      >
        {groups.map((group) => (
          <div
            key={group.id}
            role="group"
            aria-labelledby={`${uid}-g-${group.id}`}
            className="mb-1 last:mb-0"
          >
            <div
              id={`${uid}-g-${group.id}`}
              role="presentation"
              className="px-2.5 pt-1.5 pb-1 text-[11px] font-bold tracking-wide text-muted-foreground uppercase"
            >
              {group.label}
            </div>
            {group.entries.map((entry) => {
              const index = runningIndex++
              const selected = index === activeIndex
              return (
                <div
                  key={entry.key}
                  id={optionId(index)}
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerMove={() => {
                    if (!selected) setActive(index)
                  }}
                  onClick={() => choose(entry)}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2",
                    selected ? "bg-primary/10 ring-1 ring-primary/20" : "hover:bg-muted/60"
                  )}
                >
                  {entry.type === "action" ? (
                    <ActionRow action={entry.action} />
                  ) : (
                    <ItemRow entry={entry} />
                  )}
                </div>
              )
            })}
          </div>
        ))}

        {showEmpty && (
          <p className="px-3 py-5 text-center text-sm text-muted-foreground" role="status">
            {loading && items.length === 0
              ? "Looking through your things…"
              : `Nothing matches “${query.trim()}”. Try fewer or shorter words.`}
          </p>
        )}
        {!terms.length && !loading && !groups.some((g) => g.id === "recent") && (
          <p className="px-3 pb-3 text-center text-xs text-muted-foreground">
            Notes, tasks, projects and more will show up here as you add them.
          </p>
        )}
      </div>

      <div className="hidden items-center gap-3 border-t border-border/70 px-3.5 py-2 text-[11px] text-muted-foreground sm:flex">
        <span>
          <kbd className="font-sans font-bold">↑↓</kbd> move
        </span>
        <span>
          <kbd className="font-sans font-bold">↵</kbd> open
        </span>
        <span className="flex-1" />
        <span>{loading && items.length === 0 ? "Loading…" : `${items.length} items indexed`}</span>
      </div>

      <div className="sr-only" aria-live="polite" role="status">
        {terms.length
          ? `${flat.length} ${flat.length === 1 ? "result" : "results"}`
          : ""}
      </div>
    </div>
  )
}

function Marked({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? (
          <mark
            key={index}
            className="rounded-sm bg-primary/25 px-0.5 text-foreground"
          >
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        )
      )}
    </>
  )
}

function ActionRow({ action }: { action: PaletteAction }) {
  const Icon = action.icon
  return (
    <>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-card text-foreground/80 shadow-sm">
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-bold">{action.label}</span>
      {action.hint && (
        <kbd className="hidden rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground sm:inline">
          {action.hint}
        </kbd>
      )}
    </>
  )
}

function ItemRow({ entry }: { entry: Extract<Entry, { type: "item" }> }) {
  const meta = KIND_META[entry.item.kind]
  const Icon = meta.icon
  return (
    <>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-card text-foreground/80 shadow-sm">
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold">
          <Marked segments={entry.title} />
        </span>
        {entry.detail.length > 0 && (
          <span className="block truncate text-xs font-medium text-muted-foreground">
            <Marked segments={entry.detail} />
          </span>
        )}
      </span>
      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
        {meta.label}
      </span>
    </>
  )
}
