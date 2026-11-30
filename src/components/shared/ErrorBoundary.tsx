import { Component } from "react"
import type { ErrorInfo, ReactNode } from "react"
import { AlertTriangle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"

interface ErrorBoundaryProps {
  children: ReactNode
  /** Shown in the heading, e.g. "Planner". Omit for the whole app. */
  label?: string
  /** When any of these change, a shown error is cleared (e.g. switching views). */
  resetKeys?: readonly unknown[]
  /** Fill the screen (app level) or just the space the view occupies. */
  fullScreen?: boolean
}

interface ErrorBoundaryState {
  error: Error | null
}

/** A lazy chunk that 404s after a deploy, or an offline load of a view never opened before. */
const isChunkError = (error: Error) =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk \d+ failed/i.test(
    error.message
  )

const sameKeys = (a: readonly unknown[] = [], b: readonly unknown[] = []) =>
  a.length === b.length && a.every((value, index) => Object.is(value, b[index]))

/**
 * Keeps one broken view from blanking the whole app. Shows a plain message with
 * a retry instead, and explains the common "new version / offline" chunk failure.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Kaizen view crashed:", error, info.componentStack)
  }

  componentDidUpdate(previous: ErrorBoundaryProps) {
    if (this.state.error && !sameKeys(previous.resetKeys, this.props.resetKeys)) {
      this.setState({ error: null })
    }
  }

  private reset = () => this.setState({ error: null })

  private reload = () => window.location.reload()

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    const chunk = isChunkError(error)

    return (
      <div
        role="alert"
        className={`flex flex-col items-center justify-center gap-4 px-6 text-center ${
          this.props.fullScreen ? "min-h-screen" : "min-h-[50vh]"
        }`}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border/70 bg-card text-destructive shadow-sm">
          <AlertTriangle className="h-6 w-6" aria-hidden />
        </div>
        <div className="max-w-md space-y-1.5">
          <h2 className="text-lg font-bold tracking-tight text-foreground">
            {chunk ? "This part of Kaizen couldn't load" : this.props.label ? `${this.props.label} hit a problem` : "This screen hit a problem"}
          </h2>
          <p className="text-sm leading-6 text-muted-foreground">
            {chunk
              ? "You may be offline, or Kaizen was just updated. Check your connection and reload; your data is safe."
              : "Something went wrong while showing this screen. Your data is safe. Try again, or reload the app if it keeps happening."}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {!chunk && (
            <Button variant="outline" onClick={this.reset} className="rounded-xl">
              Try again
            </Button>
          )}
          <Button onClick={this.reload} className="gap-2 rounded-xl">
            <RefreshCw className="h-4 w-4" aria-hidden />
            Reload app
          </Button>
        </div>
        {!chunk && (
          <details className="max-w-md text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none">Technical details</summary>
            <p className="mt-1 break-words font-mono">{error.message}</p>
          </details>
        )}
      </div>
    )
  }
}
