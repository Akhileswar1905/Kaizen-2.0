import { useCallback, useEffect, useMemo, useState } from "react"
import { format } from "date-fns"
import {
  AlertTriangle,
  Brain,
  ExternalLink,
  HelpCircle,
  Lightbulb,
  Loader2,
  Orbit,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Spline,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useBrainData } from "@/hooks/useBrainData"
import { useWorkspace } from "@/contexts/WorkspaceContext"
import { formatMoney, type ActiveView } from "@/lib/workspace"
import { AREAS, AREA_ORDER, CORE_ID, buildGraph } from "@/lib/brain/graph"
import { AREA_REGION, REGIONS } from "@/lib/brain/anatomy"
import { layoutGraph } from "@/lib/brain/layout"
import type { AreaId, BrainGraph, BrainNode } from "@/lib/brain/types"
import { BrainScene, NODE_DIM, NODE_HIDDEN, NODE_NORMAL } from "./BrainScene"
import { BrainExitButton } from "./BrainExitButton"
import { GLASS_PANEL, useIsDark } from "./world"

const KIND_LABEL: Record<BrainNode["kind"], string> = {
  core: "Your workspace",
  area: "Area",
  habit: "Habit",
  todo: "Task",
  note: "Note",
  folder: "Folder",
  tag: "Tag",
  project: "Project",
  task: "Project task",
  category: "Category",
  learning: "Learning item",
  entry: "Journal entry",
  event: "Calendar event",
  page: "Page",
}

const FAILED_LABEL: Record<string, string> = {
  habits: "habits",
  habitLogs: "habit history",
  todos: "tasks",
  notes: "notes",
  folders: "note folders",
  projects: "projects",
  projectTasks: "project tasks",
  expenses: "finance",
  learningItems: "learning",
  journals: "journal",
  blocks: "calendar",
}

/** Visible keyboard focus for the plain buttons below. */
const FOCUS_RING =
  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"

const swatch = (area: AreaId | null) => (area ? AREAS[area].color : "#94a3b8")

function webglAvailable() {
  try {
    const canvas = document.createElement("canvas")
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"))
  } catch {
    return false
  }
}

function ToolButton({
  label,
  active,
  glass,
  onClick,
  children,
}: {
  label: string
  active?: boolean
  /** Sits inside a glass toolbar, so it drops its own border. */
  glass?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Button
      type="button"
      variant={active ? "secondary" : glass ? "ghost" : "outline"}
      size="icon"
      className="h-9 w-9 rounded-xl"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

function SearchBox({
  query,
  onQueryChange,
  results,
  onPick,
  glass = false,
}: {
  query: string
  onQueryChange: (query: string) => void
  results: BrainNode[]
  onPick: (id: string) => void
  glass?: boolean
}) {
  return (
    <>
      <label className="relative block">
        <span className="sr-only">Search your brain</span>
        <Search
          className="pointer-events-none absolute top-1/2 left-3 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search everything…"
          className={cn(
            "h-9 w-full rounded-xl border pr-8 pl-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
            glass
              ? "border-border/60 bg-background/60"
              : "border-border/70 bg-background/85 shadow-sm backdrop-blur"
          )}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => onQueryChange("")}
            className={cn(
              "absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground",
              FOCUS_RING
            )}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </label>
      {query.trim() && (
        <ul
          className={cn(
            "mt-1.5 overflow-hidden rounded-xl border text-sm",
            glass
              ? "max-h-[min(40vh,18rem)] overflow-y-auto border-border/60 bg-background/60"
              : "border-border/70 bg-background/95 shadow-lg backdrop-blur"
          )}
        >
          {results.length === 0 && (
            <li className="px-3 py-2 text-muted-foreground">Nothing matches</li>
          )}
          {results.map((node) => (
            <li key={node.id}>
              <button
                type="button"
                onClick={() => onPick(node.id)}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted focus-visible:ring-inset",
                  FOCUS_RING
                )}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: swatch(node.area) }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{node.label}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {KIND_LABEL[node.kind]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function AreaLegend({
  graph,
  hiddenAreas,
  onToggle,
  glass = false,
  className,
  tourId,
}: {
  graph: BrainGraph
  hiddenAreas: Set<AreaId>
  onToggle: (area: AreaId) => void
  glass?: boolean
  className?: string
  tourId?: string
}) {
  return (
    <div role="group" aria-label="Show or hide lobes" className={className} data-tour={tourId}>
      {AREA_ORDER.filter((area) => graph.counts[area]).map((area) => {
        const off = hiddenAreas.has(area)
        return (
          <button
            key={area}
            type="button"
            aria-pressed={!off}
            onClick={() => onToggle(area)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-opacity",
              glass
                ? "border-border/60 bg-background/70 shadow-lg backdrop-blur-md"
                : "border-border/70 bg-background/85 shadow-sm backdrop-blur",
              FOCUS_RING,
              off && "opacity-45"
            )}
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: AREAS[area].color }}
              aria-hidden
            />
            {AREAS[area].label}
            <span className="text-muted-foreground">{graph.counts[area]}</span>
          </button>
        )
      })}
    </div>
  )
}

function NodeDetails({
  node,
  neighbors,
  onClear,
  onFocus,
  onOpen,
  canOpen,
  pageLabel,
}: {
  node: BrainNode
  neighbors: BrainNode[]
  onClear: () => void
  onFocus: (id: string) => void
  onOpen: (view: ActiveView) => void
  canOpen: (view: ActiveView) => boolean
  pageLabel: (view: ActiveView) => string
}) {
  const view = node.view
  return (
    <>
      <div className="flex items-start gap-2">
        <span
          className="mt-1.5 h-3 w-3 shrink-0 rounded-full"
          style={{ background: swatch(node.area) }}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            {KIND_LABEL[node.kind]}
            {node.area && node.kind !== "area"
              ? ` · ${AREAS[node.area].label}`
              : ""}
          </p>
          <h2 className="text-base leading-snug font-bold break-words">
            {node.label}
          </h2>
          {node.kind === "area" && node.area && (
            <p className="text-xs text-muted-foreground">
              {REGIONS[AREA_REGION[node.area]].label}
            </p>
          )}
          {node.subtitle && (
            <p className="mt-0.5 [overflow-wrap:anywhere] text-muted-foreground">
              {node.subtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label="Close details"
          onClick={onClear}
          className={cn(
            "rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground",
            FOCUS_RING
          )}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {node.alert && (
        <p className="flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-300">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> Needs attention
        </p>
      )}

      {view &&
        (canOpen(view) ? (
          <Button size="sm" className="rounded-xl" onClick={() => onOpen(view)}>
            <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Open{" "}
            {pageLabel(view)}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">
            The {pageLabel(view)} page is hidden. Turn it on in Preferences to
            open it.
          </p>
        ))}

      {neighbors.length > 0 && (
        <div>
          <p className="mb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Connected to {neighbors.length}
          </p>
          <ul className="flex flex-col">
            {neighbors.slice(0, 12).map((neighbor) => (
              <li key={neighbor.id}>
                <button
                  type="button"
                  onClick={() => onFocus(neighbor.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-muted",
                    FOCUS_RING
                  )}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: swatch(neighbor.area) }}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {neighbor.label}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {KIND_LABEL[neighbor.kind]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

function Insights({
  graph,
  onFocus,
  onHide,
  showHelp,
}: {
  graph: BrainGraph
  onFocus: (id: string) => void
  /** Shown as a close button when the panel can be dismissed. */
  onHide?: () => void
  showHelp: boolean
}) {
  return (
    <>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Insights
          </p>
          <h2 className="text-base font-bold">What stands out</h2>
        </div>
        {onHide && (
          <button
            type="button"
            aria-label="Close insights"
            onClick={onHide}
            className={cn(
              "rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground",
              FOCUS_RING
            )}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {graph.insights.length === 0 ? (
        <p className="text-muted-foreground">
          Nothing needs your attention. Click any node to explore it.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {graph.insights.map((insight) => (
            <li key={insight.id}>
              <button
                type="button"
                disabled={!insight.nodeId}
                onClick={() => insight.nodeId && onFocus(insight.nodeId)}
                className={cn(
                  "w-full rounded-xl px-2.5 py-2 text-left text-[13px] leading-snug",
                  FOCUS_RING,
                  insight.tone === "warn" &&
                    "bg-rose-500/10 text-rose-700 dark:text-rose-300",
                  insight.tone === "good" &&
                    "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                  insight.tone === "info" && "bg-muted text-foreground",
                  insight.nodeId && "hover:brightness-95"
                )}
              >
                {insight.text}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-col gap-1 border-t border-border/60 pt-2.5">
        <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Lobes
        </p>
        <ul className="grid grid-cols-1 gap-0.5 text-xs">
          {AREA_ORDER.filter((area) => graph.counts[area]).map((area) => (
            <li key={area} className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: AREAS[area].color }}
                aria-hidden
              />
              <span className="font-medium">{AREAS[area].label}</span>
              <span className="truncate text-muted-foreground">
                · {REGIONS[AREA_REGION[area]].label}
              </span>
            </li>
          ))}
        </ul>
        {showHelp && (
          <p className="mt-1 text-xs text-muted-foreground">
            Drag to orbit · scroll to zoom · click a node to focus it.
          </p>
        )}
      </div>
    </>
  )
}

type BrainViewProps = {
  onNavigate: (view: ActiveView) => void
  /** Close button in the dialog; the Exit button in the world. */
  onClose: () => void
  /** Lets the host ask "did Escape just clear a selection?" before closing. */
  registerEscape?: (handler: (() => boolean) | null) => void
  /**
   * Full-screen "brain world" layout: the canvas fills the screen under
   * floating glass panels, with stars and an idle orbit. The host paints the
   * space backdrop. Opening an item only calls onNavigate (the host decides
   * whether that leaves the world).
   */
  immersive?: boolean
  /** Immersive only: shows a "?" button in the toolbar that replays the world's tour. */
  onStartTour?: () => void
}

export function BrainView({
  onNavigate,
  onClose,
  registerEscape,
  immersive = false,
  onStartTour,
}: BrainViewProps) {
  const { data, loading, failed, reload } = useBrainData()
  const { settings, pages, isPageVisible } = useWorkspace()
  const dark = useIsDark()
  const [canRender] = useState(webglAvailable)
  const [reducedMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )

  const [graph, setGraph] = useState<BrainGraph | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [hiddenAreas, setHiddenAreas] = useState<Set<AreaId>>(new Set())
  const [attentionOnly, setAttentionOnly] = useState(false)
  const [showLinks, setShowLinks] = useState(true)
  const [autoRotate, setAutoRotate] = useState(!reducedMotion)
  const [resetSignal, setResetSignal] = useState(0)
  // The world keeps insights tucked away until asked for.
  const [showInsights, setShowInsights] = useState(false)

  const currency = settings.currency

  // Layout is cheap now, but building after the first paint keeps opening snappy.
  useEffect(() => {
    if (loading) return
    const timer = window.setTimeout(() => {
      const next = buildGraph(data, {
        today: format(new Date(), "yyyy-MM-dd"),
        formatMoney: (amount) => formatMoney(amount, currency, 0),
      })
      layoutGraph(next.nodes, next.edges)
      setGraph(next)
    }, 30)
    return () => window.clearTimeout(timer)
  }, [data, loading, currency])

  useEffect(() => {
    if (!registerEscape) return
    registerEscape(() => {
      if (!selectedId) return false
      setSelectedId(null)
      return true
    })
    return () => registerEscape(null)
  }, [registerEscape, selectedId])

  const nodeById = useMemo(
    () => new Map((graph?.nodes ?? []).map((n) => [n.id, n])),
    [graph]
  )

  const neighbors = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const edge of graph?.edges ?? []) {
      map.set(edge.source, [...(map.get(edge.source) ?? []), edge.target])
      map.set(edge.target, [...(map.get(edge.target) ?? []), edge.source])
    }
    return map
  }, [graph])

  // A selection that no longer exists (after a reload) is simply ignored.
  const selected = selectedId ? nodeById.get(selectedId) : undefined

  const states = useMemo(() => {
    const result = new Uint8Array(graph?.nodes.length ?? 0)
    const needle = query.trim().toLowerCase()
    const focus = selected
      ? new Set([selected.id, ...(neighbors.get(selected.id) ?? [])])
      : null
    graph?.nodes.forEach((node, i) => {
      if (node.area && hiddenAreas.has(node.area))
        return void (result[i] = NODE_HIDDEN)
      let dim = false
      if (focus && !focus.has(node.id)) dim = true
      if (
        attentionOnly &&
        node.kind !== "core" &&
        node.kind !== "area" &&
        !node.alert
      )
        dim = true
      if (needle && node.kind !== "core" && node.kind !== "area") {
        const hay = `${node.label} ${node.subtitle ?? ""}`.toLowerCase()
        if (!hay.includes(needle)) dim = true
      }
      result[i] = dim ? NODE_DIM : NODE_NORMAL
    })
    return result
  }, [graph, hiddenAreas, attentionOnly, query, selected, neighbors])

  const activeAreas = useMemo(
    () =>
      new Set(
        AREA_ORDER.filter(
          (area) => graph?.counts[area] && !hiddenAreas.has(area)
        )
      ),
    [graph, hiddenAreas]
  )

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle || !graph) return []
    return graph.nodes
      .filter((n) => n.kind !== "core" && !(n.area && hiddenAreas.has(n.area)))
      .filter((n) =>
        `${n.label} ${n.subtitle ?? ""}`.toLowerCase().includes(needle)
      )
      .slice(0, 7)
  }, [query, graph, hiddenAreas])

  const toggleArea = useCallback((area: AreaId) => {
    setHiddenAreas((current) => {
      const next = new Set(current)
      if (next.has(area)) next.delete(area)
      else next.add(area)
      return next
    })
  }, [])

  const focusNode = useCallback((id: string) => {
    setSelectedId(id)
    setHoveredId(null)
  }, [])

  const openPage = (view: ActiveView) => {
    onNavigate(view)
    // The dialog gets out of the way; the world leaves that to its host.
    if (!immersive) onClose()
  }
  const pageLabel = (view: ActiveView) =>
    pages.find((p) => p.id === view)?.label ?? "page"

  const linkCount = graph?.edges.filter((e) => e.kind === "link").length ?? 0
  const itemCount = graph
    ? graph.nodes.filter((n) => n.kind !== "core" && n.kind !== "area").length
    : 0
  const isEmpty = !!graph && itemCount === 0
  const building = loading || !graph

  const selectedNeighbors = selected
    ? (neighbors.get(selected.id) ?? [])
        .map((id) => nodeById.get(id))
        .filter((n): n is BrainNode => !!n && n.id !== CORE_ID)
        .sort((a, b) => b.degree - a.degree)
    : []

  const stats =
    graph && !isEmpty
      ? `${itemCount} items · ${linkCount} connections · ${activeAreas.size} lobes active`
      : "Everything in Kaizen, mapped onto one brain."

  const failedNotice = failed.length > 0 && (
    <>
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
      Couldn't load {failed.map((f) => FAILED_LABEL[f] ?? f).join(", ")}
    </>
  )

  const tools = graph && (
    <>
      {!isEmpty && (
        <>
          <ToolButton
            label="Only show items that need attention"
            active={attentionOnly}
            glass={immersive}
            onClick={() => setAttentionOnly((v) => !v)}
          >
            <AlertTriangle className="h-4 w-4" />
          </ToolButton>
          <ToolButton
            label="Show connections"
            active={showLinks}
            glass={immersive}
            onClick={() => setShowLinks((v) => !v)}
          >
            <Spline className="h-4 w-4" />
          </ToolButton>
        </>
      )}
      <ToolButton
        label="Auto-rotate"
        active={autoRotate}
        glass={immersive}
        onClick={() => setAutoRotate((v) => !v)}
      >
        <Orbit className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        label="Reset view"
        glass={immersive}
        onClick={() => {
          setSelectedId(null)
          setResetSignal((n) => n + 1)
        }}
      >
        <RotateCcw className="h-4 w-4" />
      </ToolButton>
      <ToolButton label="Refresh data" glass={immersive} onClick={reload}>
        <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
      </ToolButton>
      {immersive && !isEmpty && (
        <ToolButton
          label="Insights"
          active={showInsights}
          glass
          onClick={() => setShowInsights((v) => !v)}
        >
          <Lightbulb className="h-4 w-4" />
        </ToolButton>
      )}
      {immersive && onStartTour && (
        <span data-tour="brain-help" className="inline-flex">
          <ToolButton label="Take the tour" glass onClick={onStartTour}>
            <HelpCircle className="h-4 w-4" />
          </ToolButton>
        </span>
      )}
    </>
  )

  const scene = canRender && graph && (
    <div
      className="absolute inset-0"
      role="img"
      aria-label={`3D brain map of ${itemCount} items across your workspace. Use the search box or the legend to browse as text.`}
    >
      <BrainScene
        graph={graph}
        states={states}
        activeAreas={activeAreas}
        selectedId={selected?.id ?? null}
        hoveredId={hoveredId}
        onSelect={setSelectedId}
        onHover={setHoveredId}
        autoRotate={autoRotate}
        showLinks={showLinks}
        dark={dark}
        reducedMotion={reducedMotion}
        resetSignal={resetSignal}
        immersive={immersive}
      />
    </div>
  )

  const wakingUp = building && canRender && (
    <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Waking up your
      brain…
    </div>
  )

  const noWebgl = (
    <>
      <Brain className="h-8 w-8 text-muted-foreground" aria-hidden />
      <p className="font-semibold">3D view isn't available</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        Your browser or device has WebGL turned off. Enable hardware
        acceleration to see your brain.
      </p>
    </>
  )

  const emptyNote = (
    <>
      <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-violet-500" aria-hidden />
      <p>
        <span className="font-semibold">Your brain is quiet — for now.</span>{" "}
        <span className="text-muted-foreground">
          Add habits, tasks, notes or projects and they'll light up their lobe
          here.
        </span>
      </p>
    </>
  )

  if (immersive) {
    const panelOpen = !!graph && !isEmpty && (!!selected || showInsights)
    return (
      <div className="relative h-full w-full overflow-hidden text-foreground">
        {scene}
        {wakingUp}

        {!canRender && (
          <div className="absolute inset-0 flex items-center justify-center px-4">
            <div
              className={cn(
                GLASS_PANEL,
                "flex flex-col items-center gap-2 px-6 py-6 text-center"
              )}
            >
              {noWebgl}
            </div>
          </div>
        )}

        {isEmpty && (
          <div className="absolute inset-x-0 bottom-6 flex justify-center px-4">
            <div
              className={cn(
                GLASS_PANEL,
                "flex max-w-sm items-start gap-3 p-4 text-sm"
              )}
            >
              {emptyNote}
            </div>
          </div>
        )}

        {/* Top HUD: title + search on the left, tools + Exit on the right. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col gap-2 p-3 md:flex-row md:items-start md:justify-between md:p-5">
          <div
            className={cn(
              GLASS_PANEL,
              "pointer-events-auto order-2 w-full p-3 md:order-1 md:w-80"
            )}
            data-tour="brain-search"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                <Brain className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <h1 className="text-sm leading-tight font-extrabold">
                  Second Brain
                </h1>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Drag to look around, scroll to zoom, click a light to focus
                  it.
                </p>
              </div>
            </div>
            {graph && !isEmpty && (
              <p className="mt-2 truncate text-[11px] font-semibold text-muted-foreground">
                {stats}
              </p>
            )}
            {failedNotice && (
              <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                {failedNotice}
              </p>
            )}
            {graph && !isEmpty && (
              <div className="mt-2.5">
                <SearchBox
                  query={query}
                  onQueryChange={setQuery}
                  results={results}
                  onPick={focusNode}
                  glass
                />
              </div>
            )}
          </div>

          <div className="pointer-events-auto order-1 flex shrink-0 items-center gap-2 self-end md:order-2 md:self-start">
            {tools && (
              <div
                role="group"
                aria-label="View tools"
                data-tour="brain-tools"
                className={cn(GLASS_PANEL, "flex h-12 items-center gap-0.5 px-1.5")}
              >
                {tools}
              </div>
            )}
            <span data-tour="brain-exit" className="inline-flex">
              <BrainExitButton onClick={onClose} />
            </span>
          </div>
        </div>

        {/* Details for the selection, or insights when asked for. */}
        {panelOpen && (
          <aside
            aria-label={selected ? "Selected item" : "Insights"}
            className={cn(
              GLASS_PANEL,
              "absolute z-10 flex flex-col gap-3 overflow-y-auto p-4 text-sm",
              // Phones: a sheet above the legend.
              "max-md:inset-x-3 max-md:bottom-14 max-md:max-h-[45%]",
              // Larger screens: a floating inspector under the tools.
              "md:top-[5.75rem] md:right-5 md:max-h-[calc(100%-13rem)] md:w-80"
            )}
          >
            {selected ? (
              <NodeDetails
                node={selected}
                neighbors={selectedNeighbors}
                onClear={() => setSelectedId(null)}
                onFocus={focusNode}
                onOpen={openPage}
                canOpen={isPageVisible}
                pageLabel={pageLabel}
              />
            ) : (
              graph && (
                <Insights
                  graph={graph}
                  onFocus={focusNode}
                  onHide={() => setShowInsights(false)}
                  showHelp={false}
                />
              )
            )}
          </aside>
        )}

        {/* Lobe filters. One scrolling row on phones; clear of the corner
            button on larger screens. */}
        {graph && !isEmpty && (
          <AreaLegend
            graph={graph}
            hiddenAreas={hiddenAreas}
            onToggle={toggleArea}
            glass
            tourId="brain-legend"
            className="absolute right-3 bottom-3 left-3 z-10 flex gap-1.5 overflow-x-auto p-0.5 [scrollbar-width:none] md:right-28 md:bottom-5 md:left-5 md:flex-wrap md:overflow-visible"
          />
        )}
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-background">
      <div className="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col gap-5 px-4 pt-5 pb-5 sm:px-6 sm:pt-7 sm:pb-6">
        <header className="flex flex-col gap-4 border-b border-border/40 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="kaizen-page-heading-icon">
              <Brain aria-hidden />
            </div>
            <div className="min-w-0">
              <h1 className="kaizen-page-heading-title">Second Brain</h1>
              <p className="kaizen-page-heading-description truncate">
                {stats}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {failedNotice && (
              <p className="hidden items-center gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-700 md:flex dark:text-amber-300">
                {failedNotice}
              </p>
            )}
            {tools && (
              <>
                {tools}
                <span
                  className="mx-0.5 hidden h-6 w-px bg-border/70 sm:block"
                  aria-hidden
                />
              </>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0 rounded-xl"
              aria-label="Close Second Brain"
              title="Close (Esc)"
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="relative flex min-h-[26rem] flex-1 overflow-hidden rounded-2xl border border-border/70 bg-card">
          <div className="relative min-w-0 flex-1">
            {scene}
            {wakingUp}

            {!canRender && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
                {noWebgl}
              </div>
            )}

            {isEmpty && (
              <div className="absolute inset-x-0 bottom-6 flex justify-center px-4">
                <div className="flex max-w-sm items-start gap-3 rounded-2xl border border-border/70 bg-background/90 p-4 text-sm shadow-lg backdrop-blur">
                  {emptyNote}
                </div>
              </div>
            )}

            {/* Search */}
            {graph && !isEmpty && (
              <div className="absolute top-3 left-3 z-20 w-[calc(100%-1.5rem)] sm:w-72">
                <SearchBox
                  query={query}
                  onQueryChange={setQuery}
                  results={results}
                  onPick={focusNode}
                />
              </div>
            )}

            {/* Legend / area filters */}
            {graph && !isEmpty && (
              <AreaLegend
                graph={graph}
                hiddenAreas={hiddenAreas}
                onToggle={toggleArea}
                className="absolute right-3 bottom-3 left-3 z-10 flex flex-wrap gap-1.5"
              />
            )}
          </div>

          {/* Detail / insights panel */}
          {graph && !isEmpty && (
            <aside
              className={cn(
                "flex flex-col gap-3 overflow-y-auto p-4 text-sm",
                // Phones: a sheet over the stage that only shows for a selection.
                "max-sm:absolute max-sm:inset-x-3 max-sm:bottom-14 max-sm:z-10 max-sm:max-h-[45%] max-sm:rounded-2xl max-sm:border max-sm:border-border/70 max-sm:bg-card/95 max-sm:shadow-lg max-sm:backdrop-blur",
                // Larger screens: an inspector column inside the same window.
                "sm:w-80 sm:shrink-0 sm:border-l sm:border-border/60 sm:bg-muted/25",
                !selected && "max-sm:hidden"
              )}
            >
              {selected ? (
                <NodeDetails
                  node={selected}
                  neighbors={selectedNeighbors}
                  onClear={() => setSelectedId(null)}
                  onFocus={focusNode}
                  onOpen={openPage}
                  canOpen={isPageVisible}
                  pageLabel={pageLabel}
                />
              ) : (
                <Insights graph={graph} onFocus={focusNode} showHelp />
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  )
}
