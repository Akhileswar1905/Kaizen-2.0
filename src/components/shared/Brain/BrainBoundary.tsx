import { Component, type ReactNode } from "react"
import { X } from "lucide-react"

interface BrainBoundaryProps {
  /** What failed, e.g. "Search". */
  label: string
  children: ReactNode
}

/**
 * Keeps a failed download or crash in the search/capture dialogs from taking
 * the page down (they live outside the per-view error boundary). Shows a small
 * dismissible notice instead of the full-page fallback.
 */
export class BrainBoundary extends Component<
  BrainBoundaryProps,
  { failed: boolean; dismissed: boolean }
> {
  state = { failed: false, dismissed: false }

  static getDerivedStateFromError() {
    return { failed: true, dismissed: false }
  }

  componentDidCatch(error: Error) {
    console.error(`Second Brain ${this.props.label} failed:`, error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    if (this.state.dismissed) return null
    return (
      <div
        role="alert"
        className="fixed top-12 left-1/2 z-[120] flex w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 items-start gap-2 rounded-xl border border-border/70 bg-card px-3.5 py-2.5 text-sm shadow-lg"
      >
        <p className="flex-1 font-semibold">
          {this.props.label} couldn't load. Check your connection and reload the page.
        </p>
        <button
          type="button"
          onClick={() => this.setState({ dismissed: true })}
          aria-label="Dismiss"
          className="rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    )
  }
}
