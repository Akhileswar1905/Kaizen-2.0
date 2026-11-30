import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import { Brain, Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { ActiveView } from "@/lib/workspace"
import { BrainExitButton } from "./BrainExitButton"
import { GLASS_PANEL, spaceBackdrop, useIsDark } from "./world"

// three.js is large; it only downloads when the world first opens.
const loadBrainView = () => import("./BrainView")
const makeBrainView = () =>
  lazy(() => loadBrainView().then((m) => ({ default: m.BrainView })))

// React.lazy remembers a failed import, so a retry needs a fresh one.
let BrainView = makeBrainView()

/** Keeps the Exit button where the loaded world puts it (top right). */
function CornerExit({ onExit }: { onExit: () => void }) {
  return (
    <div className="absolute top-3 right-3 z-20 md:top-5 md:right-5">
      <BrainExitButton onClick={onExit} />
    </div>
  )
}

/**
 * Catches a failed download of the 3D code (e.g. a stale chunk after a deploy)
 * or a crash inside it, so the world shows a message and a way out instead of
 * taking the whole app down.
 */
class WorldLoadBoundary extends Component<
  { onRetry: () => void; onExit: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    console.error("Second Brain world failed:", error)
  }

  retry = () => {
    BrainView = makeBrainView()
    this.setState({ failed: false })
    // The host re-renders so its element picks up the fresh lazy component.
    this.props.onRetry()
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <>
        <div className="flex h-full items-center justify-center px-4">
          <div
            role="alert"
            className={cn(
              GLASS_PANEL,
              "flex max-w-sm flex-col items-center gap-3 px-6 py-6 text-center"
            )}
          >
            <Brain className="h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="font-semibold">Second Brain couldn't load</p>
            <p className="text-sm text-muted-foreground">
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
            </div>
          </div>
        </div>
        <CornerExit onExit={this.props.onExit} />
      </>
    )
  }
}

/**
 * The Second Brain as the whole screen: the 3D brain floating in space with
 * its own glass HUD and an Exit button. The host hides its dock while this is
 * up; the app's floating widgets stay above it.
 *
 * Escape clears a selection and otherwise does nothing; only Exit leaves.
 * Opening an item calls `onNavigate` alone, so the host decides whether
 * navigating also leaves the world.
 */
export function BrainWorld({
  onNavigate,
  onExit,
  onStartTour,
}: {
  onNavigate: (view: ActiveView) => void
  onExit: () => void
  onStartTour?: () => void
}) {
  const dark = useIsDark()
  const rootRef = useRef<HTMLDivElement>(null)
  const escapeHandler = useRef<(() => boolean) | null>(null)
  const [attempt, setAttempt] = useState(0)

  const registerEscape = useCallback((handler: (() => boolean) | null) => {
    escapeHandler.current = handler
  }, [])

  useEffect(() => {
    const root = rootRef.current
    // Whatever opened the world is usually gone now; start focus inside it.
    if (root && !root.contains(document.activeElement)) {
      root.focus({ preventScroll: true })
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      // A dialog or menu on top owns its own Escape.
      const target = event.target
      if (
        target instanceof Node &&
        target !== document.body &&
        !root?.contains(target)
      )
        return
      if (escapeHandler.current?.()) event.preventDefault()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [])

  // Portalled to <body> so no page chrome (padding, transforms) can box it in.
  return createPortal(
    <div
      ref={rootRef}
      tabIndex={-1}
      role="region"
      aria-label="Second Brain"
      className="fixed inset-0 z-[5] overflow-hidden text-foreground outline-none"
      style={{ background: spaceBackdrop(dark) }}
    >
      <WorldLoadBoundary
        onRetry={() => setAttempt((n) => n + 1)}
        onExit={onExit}
      >
        <Suspense
          fallback={
            <>
              <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Waking
                up your brain…
              </div>
              <CornerExit onExit={onExit} />
            </>
          }
        >
          <BrainView
            key={attempt}
            immersive
            onNavigate={onNavigate}
            onClose={onExit}
            onStartTour={onStartTour}
            registerEscape={registerEscape}
          />
        </Suspense>
      </WorldLoadBoundary>
    </div>,
    document.body
  )
}
