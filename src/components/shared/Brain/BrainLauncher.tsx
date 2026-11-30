import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { Brain, Loader2, Network, Plus, RefreshCw, Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { searchShortcutLabel } from "@/hooks/useBrainShortcuts"
import type { ActiveView } from "@/lib/workspace"

// three.js is large; it only downloads when the brain is first opened
// (or hovered, so it's usually ready by the time the click lands).
const loadBrainView = () => import("./BrainView")
const makeBrainView = () =>
  lazy(() => loadBrainView().then((m) => ({ default: m.BrainView })))

// React.lazy remembers a failed import, so a retry needs a fresh one.
let BrainView = makeBrainView()

/**
 * Catches a failed download of the 3D code (e.g. a stale chunk after a deploy,
 * or the dev server re-bundling) so it shows a message instead of taking the
 * whole app down.
 */
class BrainLoadBoundary extends Component<
  { onClose: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  retry = () => {
    BrainView = makeBrainView()
    this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center"
      >
        <Brain className="h-8 w-8 text-muted-foreground" aria-hidden />
        <p className="font-semibold">Second Brain couldn't load</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          This usually happens right after the app updates. Try again, or
          reload the page if it keeps happening.
        </p>
        <div className="mt-1 flex gap-2">
          <Button size="sm" className="rounded-xl" onClick={this.retry}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Try again
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="rounded-xl"
            onClick={() => window.location.reload()}
          >
            Reload page
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="rounded-xl"
            onClick={this.props.onClose}
          >
            Close
          </Button>
        </div>
      </div>
    )
  }
}

/** The full-screen 3D graph, opened from the speed dial or the search palette. */
export function BrainGraphDialog({
  open,
  onOpenChange,
  onNavigate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onNavigate: (view: ActiveView) => void
}) {
  const escapeHandler = useRef<(() => boolean) | null>(null)

  const registerEscape = useCallback((handler: (() => boolean) | null) => {
    escapeHandler.current = handler
  }, [])

  const close = () => onOpenChange(false)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onEscapeKeyDown={(event) => {
          // First Escape clears a selection; the next one closes.
          if (escapeHandler.current?.()) event.preventDefault()
        }}
        className="top-0 left-0 flex h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-background p-0 ring-0 sm:max-w-none"
      >
        <DialogTitle className="sr-only">Second Brain</DialogTitle>
        {open && (
          <BrainLoadBoundary onClose={close}>
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Waking up your
                  brain…
                </div>
              }
            >
              <BrainView
                onNavigate={onNavigate}
                onClose={close}
                registerEscape={registerEscape}
              />
            </Suspense>
          </BrainLoadBoundary>
        )}
      </DialogContent>
    </Dialog>
  )
}

interface BrainLauncherProps {
  onCapture: () => void
  onSearch: () => void
  onExplore: () => void
}

/**
 * Small speed-dial button: quick capture, search, and the graph. Rendered by
 * Kaizen only while the Second Brain is switched on.
 */
export function BrainLauncher({ onCapture, onSearch, onExplore }: BrainLauncherProps) {
  const [expanded, setExpanded] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!expanded) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setExpanded(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setExpanded(false)
        mainRef.current?.focus()
      }
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [expanded])

  const pick = (action: () => void) => () => {
    setExpanded(false)
    action()
  }

  const entries = [
    { label: "Quick capture", hint: "C", icon: Plus, run: pick(onCapture), prefetch: false },
    { label: "Search", hint: searchShortcutLabel(), icon: Search, run: pick(onSearch), prefetch: false },
    { label: "Explore graph", hint: null, icon: Network, run: pick(onExplore), prefetch: true },
  ]

  return (
    <div
      ref={rootRef}
      data-tour="brain-fab"
      className="kaizen-brain-fab fixed right-4 bottom-24 z-[46] flex flex-col-reverse items-end gap-2 sm:right-6 sm:bottom-8"
    >
      <button
        ref={mainRef}
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-label={expanded ? "Close Second Brain tools" : "Open Second Brain tools"}
        aria-expanded={expanded}
        aria-controls={expanded ? menuId : undefined}
        title="Second Brain"
        className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-1 ring-white/30 transition-transform duration-200 hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 sm:h-14 sm:w-14"
      >
        {expanded ? (
          <X className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden />
        ) : (
          <Brain className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden />
        )}
      </button>

      {expanded && (
        <div
          id={menuId}
          role="group"
          aria-label="Second Brain tools"
          className="flex flex-col-reverse items-end gap-2 animate-in fade-in slide-in-from-bottom-2 duration-150 motion-reduce:animate-none"
        >
          {entries.map(({ label, hint, icon: Icon, run, prefetch }) => (
            <button
              key={label}
              type="button"
              onClick={run}
              onPointerEnter={prefetch ? () => void loadBrainView().catch(() => {}) : undefined}
              onFocus={prefetch ? () => void loadBrainView().catch(() => {}) : undefined}
              className="flex items-center gap-2 rounded-full border border-border/70 bg-card py-2 pr-3.5 pl-3 text-sm font-bold text-foreground shadow-lg transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Icon className="h-4 w-4 text-primary" aria-hidden />
              {label}
              {hint && (
                <kbd className="ml-1 hidden rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground sm:inline">
                  {hint}
                </kbd>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
