import type { ReactNode } from "react"
import { ArrowDownRight, ArrowUpRight, Wallet } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  budgetState,
  changePct,
  currentMonth,
  dayOfMonthFor,
  daysIn,
  type BudgetLine,
  type BudgetState,
  type Insight,
  type MonthSummary,
} from "@/lib/finance"

type MoneyOverviewProps = {
  ym: string
  today: Date
  summary: MonthSummary
  previous: MonthSummary
  budget: BudgetLine[]
  insights: Insight[]
  formatMoney: (n: number) => string
}

const BAR: Record<BudgetState, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  over: "bg-destructive",
}

const DOT: Record<Insight["tone"], string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  info: "bg-muted-foreground/50",
}

/** A modest, honest comparison with last month, or null when it would mislead. */
function comparison(
  kind: "spent" | "income",
  ym: string,
  today: Date,
  summary: MonthSummary,
  previous: MonthSummary
): { text: string; tone: "good" | "warn" | "muted"; direction: "up" | "down" } | null {
  const now = kind === "spent" ? summary.spent : summary.income
  const before = kind === "spent" ? previous.spent : previous.income
  const change = changePct(now, before)
  if (change === null || summary.count === 0) return null

  const isCurrent = ym === currentMonth(today)
  if (ym > currentMonth(today)) return null
  if (isCurrent) {
    // A part-month against a whole one is only fair late in the month, and
    // only for spending; income arrives on its own schedule.
    if (kind === "income" || today.getDate() < 20) return null
    return { text: `${Math.round((now / before) * 100)}% of last month's total so far`, tone: "muted", direction: now >= before ? "up" : "down" }
  }

  const pct = Math.abs(Math.round(change))
  if (pct < 5) return null
  const more = change > 0
  const word = pct >= 100 && more ? `${(1 + change / 100).toFixed(1)}× last month` : `${pct}% ${more ? "more" : "less"} than last month`
  const good = kind === "spent" ? !more : more
  return { text: word, tone: good ? "good" : kind === "spent" ? "warn" : "muted", direction: more ? "up" : "down" }
}

const TONE_TEXT = {
  good: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  muted: "text-muted-foreground",
}

function Delta({ data }: { data: ReturnType<typeof comparison> }) {
  if (!data) return null
  const Icon = data.direction === "up" ? ArrowUpRight : ArrowDownRight
  return (
    <p className={cn("mt-1 flex items-center gap-1 text-xs", TONE_TEXT[data.tone])}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{data.text}</span>
    </p>
  )
}

function Tile({
  label,
  value,
  caption,
  valueClass,
  muted,
  className,
  children,
}: {
  label: string
  value: string
  caption: string
  valueClass?: string
  muted?: boolean
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={cn("rounded-2xl border border-border/60 bg-card p-4 sm:p-5", className)}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1.5 text-2xl font-semibold tabular-nums tracking-tight break-words sm:text-[1.65rem]", muted && "text-muted-foreground", valueClass)}>{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{caption}</p>
      {children}
    </div>
  )
}

export function MoneyOverview({ ym, today, summary, previous, budget, insights, formatMoney }: MoneyOverviewProps) {
  const empty = summary.count === 0
  const left = summary.net
  const overspent = left < 0
  const leftLabel = overspent ? "Overspent" : "Left over"
  const leftClass = empty ? undefined : overspent ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"

  const isCurrent = ym === currentMonth(today)
  const dim = daysIn(ym)
  const dom = dayOfMonthFor(ym, today)

  const totalLimit = budget.reduce((s, b) => s + b.limit, 0)
  const totalSpent = budget.reduce((s, b) => s + b.spent, 0)
  const hasBudget = budget.length > 0 && totalLimit > 0
  const ratio = hasBudget ? totalSpent / totalLimit : 0
  const state = budgetState(ratio)
  const fill = Math.min(1, ratio) * 100
  const pace = isCurrent && dom > 0 ? (dom / dim) * 100 : null
  const pct = Math.round(ratio * 100)

  let paceNote: string | null = null
  if (hasBudget && pace !== null) {
    if (ratio * 100 > pace + 5) paceNote = "A little ahead of the line"
    else if (ratio * 100 < pace - 5) paceNote = "Comfortably behind the line"
    else paceNote = "Right on the line"
  }

  return (
    <section aria-label="Money overview" className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Tile
          label="Income"
          value={formatMoney(summary.income)}
          caption={empty ? "Nothing yet" : "Money in this month"}
          muted={empty}
        >
          <Delta data={comparison("income", ym, today, summary, previous)} />
        </Tile>
        <Tile
          label="Spent"
          value={formatMoney(summary.spent)}
          caption={empty ? "Nothing yet" : "Money out this month"}
          muted={empty}
        >
          <Delta data={comparison("spent", ym, today, summary, previous)} />
        </Tile>
        <Tile
          label={empty ? "Left over" : leftLabel}
          value={formatMoney(Math.abs(left))}
          caption={empty ? "Income minus spending" : overspent ? "More out than in" : "Income minus spending"}
          valueClass={leftClass}
          muted={empty}
          className="col-span-2 sm:col-span-1"
        >
          {!empty && summary.savingsRate !== null && (
            <p className={cn("mt-1 text-xs", overspent ? "text-destructive" : "text-emerald-600 dark:text-emerald-400")}>
              {overspent ? `${Math.abs(Math.round(summary.savingsRate * 100))}% more than your income` : `${Math.round(summary.savingsRate * 100)}% of income kept`}
            </p>
          )}
        </Tile>
      </div>

      <div className="rounded-2xl border border-border/60 bg-card p-4 sm:p-5">
        {hasBudget ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <p className="text-sm font-medium">Budgets</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {formatMoney(totalSpent)} of {formatMoney(totalLimit)} used
              </p>
            </div>
            <div className="relative mt-3">
              <div
                role="progressbar"
                aria-label="Budgets used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, pct)}
                aria-valuetext={`${pct}% of your budgets used${state === "over" ? ", over budget" : ""}`}
                className="h-2.5 overflow-hidden rounded-full bg-muted"
              >
                <div className={cn("h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500", BAR[state])} style={{ width: `${fill}%` }} />
              </div>
              {pace !== null && (
                <div
                  title="Where you would be by today"
                  className="pointer-events-none absolute -top-1 -bottom-1 w-0.5 rounded-full bg-foreground/70"
                  style={{ left: `calc(${pace}% - 1px)` }}
                  aria-hidden="true"
                />
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              <span className={state === "over" ? "text-destructive" : state === "warn" ? "text-amber-600 dark:text-amber-400" : undefined}>
                {state === "over" ? `${formatMoney(totalSpent - totalLimit)} over` : `${formatMoney(totalLimit - totalSpent)} left`}
              </span>
              {paceNote && <span> · {paceNote}</span>}
            </p>
          </>
        ) : (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />
            <p>Set a budget below to see how you are pacing.</p>
          </div>
        )}
      </div>

      {insights.length > 0 && (
        <ul className="space-y-2 rounded-2xl border border-border/60 bg-card px-4 py-3.5 sm:px-5" aria-label="Notes about this month">
          {insights.map((insight, i) => (
            <li key={`${i}-${insight.text}`} className="flex items-start gap-2.5 text-sm leading-snug">
              <span className={cn("mt-[0.4rem] h-2 w-2 shrink-0 rounded-full", DOT[insight.tone])} aria-hidden="true" />
              <span className="sr-only">{insight.tone === "good" ? "Good: " : insight.tone === "warn" ? "Heads up: " : "Note: "}</span>
              <span className="text-foreground/90">{insight.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
