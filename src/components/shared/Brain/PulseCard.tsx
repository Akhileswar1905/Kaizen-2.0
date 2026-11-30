import { format } from "date-fns"
import { ArrowUpRight, RefreshCw, Sparkles } from "lucide-react"
import { usePulse } from "@/hooks/usePulse"
import { useSecondBrain } from "@/hooks/useSecondBrain"
import { openBrainItem } from "@/lib/brain/items"
import type { PulseInsight } from "@/lib/brain/pulse"
import { cn } from "@/lib/utils"
import { resolveIcon, type ActiveView } from "@/lib/workspace"
import type { Habit } from "@/hooks/useTracker"
import type { Todo } from "@/hooks/useTodos"

const TONES: Record<PulseInsight["tone"], string> = {
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  info: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  good: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
}

type PulseCardProps = {
  habits: Habit[]
  logs: Record<string, boolean>
  todos: Todo[]
  setActiveView: (view: ActiveView) => void
}

/**
 * "What deserves your attention today": a few ranked, calm observations drawn
 * from the user's own data. It never shows an error: if data could not load
 * it simply has less to say.
 */
export function PulseCard({
  habits,
  logs,
  todos,
  setActiveView,
}: PulseCardProps) {
  const { enabled } = useSecondBrain()
  const { insights, loading, refreshing, refresh, now } = usePulse(
    { habits, logs, todos },
    enabled
  )
  if (!enabled) return null

  const open = (action: NonNullable<PulseInsight["action"]>) => {
    if ("kind" in action.target) openBrainItem(action.target)
    else setActiveView(action.target.view)
  }

  return (
    <section
      aria-label="Daily pulse"
      className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold tracking-tight">
            Daily pulse
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {format(now, "EEEE, d MMMM")}
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading || refreshing}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          aria-label="Refresh daily pulse"
          title="Refresh"
        >
          <RefreshCw
            className={cn("h-4 w-4", (loading || refreshing) && "animate-spin")}
          />
        </button>
      </div>

      {loading ? (
        <div className="mt-4 space-y-3" aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-3">
              <div className="h-8 w-8 shrink-0 animate-pulse rounded-lg bg-muted" />
              <div
                className="h-3.5 animate-pulse rounded bg-muted"
                style={{ width: 80 - row * 15 + "%" }}
              />
            </div>
          ))}
        </div>
      ) : insights.length === 0 ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <Sparkles className="h-4 w-4 shrink-0" />
          Nothing needs your attention. Nice work.
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {insights.map((insight) => {
            const Icon = resolveIcon(insight.icon)
            const { action } = insight
            return (
              <li key={insight.id} className="flex items-start gap-3">
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                    TONES[insight.tone]
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-3">
                  <p className="pt-1 text-sm font-semibold leading-snug break-words sm:pt-0">
                    {insight.text}
                  </p>
                  {action && (
                    <button
                      type="button"
                      onClick={() => open(action)}
                      className="mt-1 inline-flex shrink-0 items-center gap-1 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground sm:mt-0"
                    >
                      {action.label}
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
