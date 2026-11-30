import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ArrowLeft, ArrowRight, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export interface TourStep {
  /** Matches an element's `data-tour` attribute. Leave out for a centred card. */
  target?: string
  title: string
  body: string
  /** Where the card prefers to sit relative to the target. */
  side?: "top" | "bottom" | "left" | "right"
}

const PAD = 8
const GAP = 14
const MARGIN = 12

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** The first visible element for a tour target (desktop and phone docks both carry the same id). */
function findTarget(id: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${id}"]`)) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return el
  }
  return null
}

/** Put the card beside the target, on the side with room, kept inside the screen. */
function placeCard(target: Box, card: { width: number; height: number }, side: TourStep["side"]) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const fits = {
    bottom: target.top + target.height + GAP + card.height + MARGIN <= vh,
    top: target.top - GAP - card.height - MARGIN >= 0,
    right: target.left + target.width + GAP + card.width + MARGIN <= vw,
    left: target.left - GAP - card.width - MARGIN >= 0,
  }
  const order: NonNullable<TourStep["side"]>[] = side ? [side, "bottom", "top", "right", "left"] : ["bottom", "top", "right", "left"]
  const chosen = order.find((s) => fits[s])
  const clampX = (x: number) => Math.max(MARGIN, Math.min(x, vw - card.width - MARGIN))
  const clampY = (y: number) => Math.max(MARGIN, Math.min(y, vh - card.height - MARGIN))
  const cx = target.left + target.width / 2 - card.width / 2
  const cy = target.top + target.height / 2 - card.height / 2
  switch (chosen) {
    case "bottom": return { left: clampX(cx), top: target.top + target.height + GAP }
    case "top": return { left: clampX(cx), top: target.top - GAP - card.height }
    case "right": return { left: target.left + target.width + GAP, top: clampY(cy) }
    case "left": return { left: target.left - GAP - card.width, top: clampY(cy) }
    // Nothing fits (a huge target): sit at the bottom of the screen.
    default: return { left: clampX(vw / 2 - card.width / 2), top: clampY(vh - card.height - MARGIN) }
  }
}

/**
 * A guided tour: dims the page, spotlights one thing at a time and explains it
 * in a small card. Steps whose target is not on screen (for example a feature
 * that is switched off) are skipped. Arrow keys / Enter move along, Esc skips.
 */
export function GuidedTour({ steps, onClose }: { steps: TourStep[]; onClose: (completed: boolean) => void }) {
  // Resolve once which steps can be shown. The page does not change underneath the tour.
  const [available] = useState(() => steps.filter((s) => !s.target || findTarget(s.target)))
  const [index, setIndex] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const [cardSize, setCardSize] = useState({ width: 320, height: 190 })
  const cardRef = useRef<HTMLDivElement>(null)
  const step = available[index]
  const last = index === available.length - 1
  const reduced = useMemo(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches, [])

  const measure = useCallback(() => {
    const id = available[index]?.target
    const el = id ? findTarget(id) : null
    if (!el) return setBox(null)
    const r = el.getBoundingClientRect()
    setBox({ left: r.left - PAD, top: r.top - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 })
  }, [available, index])

  // Bring the target into view, then follow it as the page moves or resizes.
  useLayoutEffect(() => {
    const id = available[index]?.target
    const el = id ? findTarget(id) : null
    el?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" })
    let frame = 0
    const loop = () => {
      measure()
      frame = window.requestAnimationFrame(loop)
    }
    // Follow for a moment (smooth scrolling, entry animations), then rely on events.
    frame = window.requestAnimationFrame(loop)
    const stop = window.setTimeout(() => window.cancelAnimationFrame(frame), 700)
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", measure, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(stop)
      window.removeEventListener("resize", measure)
      window.removeEventListener("scroll", measure, true)
    }
  }, [available, index, measure, reduced])

  useLayoutEffect(() => {
    const node = cardRef.current
    if (!node) return
    const r = node.getBoundingClientRect()
    setCardSize((prev) => (Math.abs(prev.width - r.width) < 1 && Math.abs(prev.height - r.height) < 1 ? prev : { width: r.width, height: r.height }))
  }, [index, box])

  const next = useCallback(() => {
    if (last) onClose(true)
    else setIndex((i) => i + 1)
  }, [last, onClose])
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        onClose(false)
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        e.preventDefault()
        next()
      } else if (e.key === "ArrowLeft") {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [next, back, onClose])

  // Keep focus on the card so keyboard users and screen readers land on the current step.
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true })
  }, [index])

  if (!step) return null
  const centred = !step.target || !box
  const pos = centred
    ? { left: Math.max(MARGIN, window.innerWidth / 2 - cardSize.width / 2), top: Math.max(MARGIN, window.innerHeight / 2 - cardSize.height / 2) }
    : placeCard(box, cardSize, step.side)

  return createPortal(
    <div className="fixed inset-0 z-[200]" role="presentation">
      {/* The dim layer swallows clicks so nothing behind the tour is triggered by accident. */}
      <div className="absolute inset-0" onClick={() => undefined} />
      {box && !centred ? (
        <div
          aria-hidden
          className={cn("pointer-events-none fixed rounded-2xl ring-2 ring-white/80", !reduced && "transition-all duration-300 ease-out")}
          style={{
            left: box.left,
            top: box.top,
            width: box.width,
            height: box.height,
            boxShadow: "0 0 0 9999px rgba(8, 11, 20, 0.66), 0 0 24px 2px rgba(255,255,255,0.25)",
          }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[rgba(8,11,20,0.66)]" />
      )}
      <div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        className={cn(
          "fixed w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-2xl outline-none",
          !reduced && "transition-[left,top] duration-300 ease-out"
        )}
        style={{ left: pos.left, top: pos.top }}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="tour-title" className="text-sm font-extrabold tracking-tight">
            {step.title}
          </h2>
          <button
            type="button"
            onClick={() => onClose(false)}
            aria-label="Skip the tour"
            className="-mt-1 -mr-1 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <p id="tour-body" className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
          {step.body}
        </p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tabular-nums text-muted-foreground" aria-live="polite">
            {index + 1} of {available.length}
          </span>
          <div className="flex items-center gap-2">
            {index > 0 ? (
              <Button type="button" variant="ghost" size="sm" onClick={back} className="gap-1 rounded-lg">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                Back
              </Button>
            ) : (
              <Button type="button" variant="ghost" size="sm" onClick={() => onClose(false)} className="rounded-lg">
                Skip
              </Button>
            )}
            <Button type="button" size="sm" onClick={next} className="gap-1 rounded-lg">
              {last ? "Done" : "Next"}
              {!last && <ArrowRight className="h-3.5 w-3.5" aria-hidden />}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
