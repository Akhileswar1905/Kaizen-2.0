import { useState, type PointerEvent } from "react"
import { format, parseISO } from "date-fns"
import { cn } from "@/lib/utils"
import { categoryMeta, currentMonth, dayOfMonthFor, monthLabel, type CategoryTotal, type DayTotal, type MonthPoint } from "@/lib/finance"

type SpendingChartsProps = {
  ym: string
  today: Date
  categories: CategoryTotal[]
  days: DayTotal[]
  trend: MonthPoint[]
  selectedCategory: string | null
  onSelectCategory: (category: string | null) => void
  formatMoney: (n: number) => string
}

/** Round a value up to a tidy axis maximum (1, 2, 2.5, 5 times a power of ten). */
function niceMax(value: number): number {
  if (value <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(value))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= value) return m * p
  return 10 * p
}

/** Which of `count` equal-width slots a pointer is over. */
function slotFromPointer(e: PointerEvent<SVGSVGElement>, count: number): number {
  const rect = e.currentTarget.getBoundingClientRect()
  const x = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0
  return Math.min(count - 1, Math.max(0, Math.floor(x * count)))
}

const dayName = (date: string) => format(parseISO(date), "EEE d MMM")
const percentText = (share: number) => (share > 0 && share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`)

const OTHER_COLOR = categoryMeta("Other").color
const MAX_SLICES = 6

/* ------------------------------------------------------------------------ */
/* 1. Where it went                                                          */

function Donut({ categories, selected, onSelect, formatMoney }: { categories: CategoryTotal[]; selected: string | null; onSelect: (c: string | null) => void; formatMoney: (n: number) => string }) {
  const total = categories.reduce((s, c) => s + c.total, 0)

  // Draw the biggest few and fold the rest into "Other"; the legend lists them all.
  const top = categories.slice(0, MAX_SLICES)
  const rest = categories.slice(MAX_SLICES)
  const slices = top.map((c) => ({ name: c.category, total: c.total, color: categoryMeta(c.category).color, selectable: true }))
  if (rest.length > 0) slices.push({ name: "Other", total: rest.reduce((s, c) => s + c.total, 0), color: OTHER_COLOR, selectable: false })
  const selectedInRest = selected !== null && rest.some((c) => c.category === selected)

  const R = 44
  const C = 2 * Math.PI * R
  const gap = slices.length > 1 ? 1.5 : 0
  const arcs = slices.map((s, i) => {
    const before = slices.slice(0, i).reduce((sum, p) => sum + p.total, 0)
    const len = total > 0 ? (s.total / total) * C : 0
    return { ...s, dash: Math.max(0, len - gap), start: total > 0 ? (before / total) * C : 0 }
  })

  const selectedTotal = selected !== null ? categories.find((c) => c.category === selected) : undefined
  const summary =
    total > 0
      ? `Spending by category, ${formatMoney(total)} in total. ${categories
          .slice(0, 3)
          .map((c) => `${c.category} ${formatMoney(c.total)}, ${percentText(c.share)}`)
          .join("; ")}${categories.length > 3 ? `; and ${categories.length - 3} more` : ""}.`
      : "No spending yet this month."

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
      <div className="relative h-36 w-36 shrink-0 sm:h-40 sm:w-40">
        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label={summary}>
          <title>{summary}</title>
          <circle cx="60" cy="60" r={R} fill="none" strokeWidth="14" className={total > 0 ? "stroke-muted/60" : "stroke-muted"} />
          {arcs.map((a) => {
            const active = selected === null || selected === a.name || (a.name === "Other" && selectedInRest)
            return (
              <circle
                key={a.name}
                cx="60"
                cy="60"
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth={selected !== null && active ? 16 : 14}
                strokeDasharray={`${a.dash} ${C - a.dash}`}
                strokeDashoffset={-a.start}
                opacity={active ? 1 : 0.28}
                aria-hidden="true"
                className={cn("motion-safe:transition-opacity", a.selectable && "cursor-pointer")}
                onClick={a.selectable ? () => onSelect(selected === a.name ? null : a.name) : undefined}
              />
            )
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          {total > 0 ? (
            <>
              <span className="max-w-full text-[0.8rem] font-semibold leading-tight tabular-nums sm:text-sm">{formatMoney(selectedTotal ? selectedTotal.total : total)}</span>
              <span className="mt-0.5 max-w-full truncate text-[0.7rem] text-muted-foreground">{selectedTotal ? selectedTotal.category : "spent"}</span>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">No spending yet</span>
          )}
        </div>
      </div>

      {total > 0 && (
        <ul className={cn("w-full min-w-0 flex-1 space-y-0.5", categories.length > 6 && "max-h-64 overflow-y-auto pr-1")} aria-label="Spending by category">
          {categories.map((c) => {
            const pressed = selected === c.category
            const dim = selected !== null && !pressed
            return (
              <li key={c.category}>
                <button
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => onSelect(pressed ? null : c.category)}
                  className={cn(
                    "flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:transition-colors",
                    pressed && "bg-muted",
                    dim && "opacity-60"
                  )}
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: categoryMeta(c.category).color }} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{c.category}</span>
                  <span className="text-xs tabular-nums">{formatMoney(c.total)}</span>
                  <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{percentText(c.share)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------------ */
/* 2. Day by day                                                             */

function DayBars({ ym, today, days, formatMoney }: { ym: string; today: Date; days: DayTotal[]; formatMoney: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  const n = days.length
  const dom = dayOfMonthFor(ym, today)
  const isCurrent = ym === currentMonth(today)

  const total = days.reduce((s, d) => s + d.spent, 0)
  const avg = dom > 0 ? total / dom : 0
  const busiest = days.reduce<DayTotal | null>((best, d) => (d.spent > (best?.spent ?? 0) ? d : best), null)
  const max = niceMax(Math.max(busiest?.spent ?? 0, avg))

  const W = 310
  const TOP = 14
  const BASE = 108
  const plotH = BASE - TOP
  const slot = W / n
  const barW = Math.max(2, slot * 0.64)
  const y = (v: number) => BASE - (v / max) * plotH

  const summary =
    total > 0 && busiest
      ? `Daily spending for ${monthLabel(ym)}: ${formatMoney(total)} in total, about ${formatMoney(avg)} a day. Busiest day ${dayName(busiest.date)} at ${formatMoney(busiest.spent)}.`
      : `Daily spending for ${monthLabel(ym)}: nothing recorded.`

  const h = hover !== null ? days[hover] : null
  const labelDays = [1, 8, 15, 22, n].filter((d, i, a) => d <= n && a.indexOf(d) === i)

  let caption: string
  if (h) caption = h.day > dom ? `${dayName(h.date)} · not yet` : `${dayName(h.date)} · ${h.spent > 0 ? formatMoney(h.spent) : "nothing spent"}`
  else if (total > 0 && busiest) caption = `About ${formatMoney(avg)} a day (dashed line) · busiest ${dayName(busiest.date)}, ${formatMoney(busiest.spent)}`
  else caption = "No spending recorded this month."

  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${BASE + 2}`}
        className="h-auto w-full touch-pan-y"
        role="img"
        aria-label={summary}
        onPointerMove={(e) => setHover(slotFromPointer(e, n))}
        onPointerDown={(e) => setHover(slotFromPointer(e, n))}
        onPointerLeave={(e) => {
          // A finger lifting also "leaves"; keep the touched day on screen.
          if (e.pointerType === "mouse") setHover(null)
        }}
      >
        <title>{summary}</title>
        <line x1="0" x2={W} y1={TOP} y2={TOP} className="stroke-border" strokeWidth="0.75" strokeDasharray="2 3" />
        <text x="0" y={TOP - 4} className="fill-muted-foreground" fontSize="8.5">
          {formatMoney(max)}
        </text>
        {days.map((d, i) => {
          const future = d.day > dom
          const isToday = isCurrent && d.day === dom
          const active = hover === i
          const x = i * slot + (slot - barW) / 2
          const hgt = d.spent > 0 ? Math.max(2, (d.spent / max) * plotH) : 1.2
          return (
            <rect
              key={d.date}
              x={x}
              y={BASE - hgt}
              width={barW}
              height={hgt}
              rx={Math.min(1.5, barW / 2)}
              className={cn(
                "motion-safe:transition-[fill]",
                d.spent === 0 || future ? (active ? "fill-muted-foreground/60" : "fill-muted-foreground/20") : active || isToday ? "fill-primary" : "fill-primary/50"
              )}
            />
          )
        })}
        <line x1="0" x2={W} y1={BASE} y2={BASE} className="stroke-border" strokeWidth="1" />
        {avg > 0 && <line x1="0" x2={W} y1={y(avg)} y2={y(avg)} className="stroke-foreground/50" strokeWidth="1" strokeDasharray="4 3" />}
      </svg>
      <div className="relative mt-1 h-4 text-[0.7rem] text-muted-foreground" aria-hidden="true">
        {labelDays.map((d) => (
          <span key={d} className="absolute -translate-x-1/2 tabular-nums" style={{ left: `${((d - 0.5) / n) * 100}%` }}>
            {d}
          </span>
        ))}
      </div>
      <p className="mt-1.5 min-h-8 text-xs text-muted-foreground tabular-nums">{caption}</p>
    </div>
  )
}

/* ------------------------------------------------------------------------ */
/* 3. Last 6 months                                                          */

function TrendBars({ ym, trend, formatMoney }: { ym: string; trend: MonthPoint[]; formatMoney: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  const n = trend.length
  const max = niceMax(Math.max(0, ...trend.flatMap((p) => [p.income, p.spent])))
  const hasData = trend.some((p) => p.income > 0 || p.spent > 0)

  const W = 300
  const TOP = 14
  const BASE = 98
  const plotH = BASE - TOP
  const slot = W / n
  const barW = Math.min(14, slot * 0.28)

  const withIncome = trend.filter((p) => p.income > 0)
  const overspentMonths = withIncome.filter((p) => p.spent > p.income).length
  let note = ""
  if (overspentMonths > 0) note = `Spent more than you earned in ${overspentMonths} of the last ${withIncome.length} months with income.`
  else if (withIncome.length >= 3) note = `You spent less than you earned in each of the last ${withIncome.length} months with income.`

  const summary = hasData
    ? `Income and spending for the last ${n} months. ${trend.map((p) => `${monthLabel(p.ym, false)}: earned ${formatMoney(p.income)}, spent ${formatMoney(p.spent)}`).join("; ")}.`
    : `Income and spending for the last ${n} months: nothing recorded.`

  const h = hover !== null ? trend[hover] : null
  const caption = h ? `${monthLabel(h.ym)} · in ${formatMoney(h.income)} · out ${formatMoney(h.spent)}` : hasData ? note : "Nothing to compare yet."

  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${BASE + 2}`}
        className="h-auto w-full touch-pan-y"
        role="img"
        aria-label={summary}
        onPointerMove={(e) => setHover(slotFromPointer(e, n))}
        onPointerDown={(e) => setHover(slotFromPointer(e, n))}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setHover(null)
        }}
      >
        <title>{summary}</title>
        <line x1="0" x2={W} y1={TOP} y2={TOP} className="stroke-border" strokeWidth="0.75" strokeDasharray="2 3" />
        <text x="0" y={TOP - 4} className="fill-muted-foreground" fontSize="8.5">
          {formatMoney(max)}
        </text>
        {trend.map((p, i) => {
          const viewed = p.ym === ym
          const strong = viewed || hover === i
          const cx = i * slot + slot / 2
          const inH = p.income > 0 ? Math.max(2, (p.income / max) * plotH) : 0
          const outH = p.spent > 0 ? Math.max(2, (p.spent / max) * plotH) : 0
          return (
            <g key={p.ym}>
              {hover === i && <rect x={i * slot + 2} y={TOP - 2} width={slot - 4} height={BASE - TOP + 2} rx="4" className="fill-muted/60" />}
              <rect x={cx - barW - 1} y={BASE - inH} width={barW} height={inH} rx="2" className={cn("fill-emerald-500", !strong && "opacity-50")} />
              <rect x={cx + 1} y={BASE - outH} width={barW} height={outH} rx="2" className={cn("fill-primary", !strong && "opacity-50")} />
            </g>
          )
        })}
        <line x1="0" x2={W} y1={BASE} y2={BASE} className="stroke-border" strokeWidth="1" />
      </svg>
      <div className="mt-1 grid text-center text-[0.7rem] text-muted-foreground" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-hidden="true">
        {trend.map((p) => (
          <span key={p.ym} className={cn(p.ym === ym && "font-semibold text-foreground")}>
            {format(parseISO(`${p.ym}-01`), "MMM")}
          </span>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.7rem] text-muted-foreground" aria-hidden="true">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-emerald-500" />
          Income
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-primary" />
          Spent
        </span>
      </div>
      <p className="mt-1.5 min-h-4 text-xs text-muted-foreground tabular-nums">{caption}</p>
    </div>
  )
}

/* ------------------------------------------------------------------------ */

export function SpendingCharts({ ym, today, categories, days, trend, selectedCategory, onSelectCategory, formatMoney }: SpendingChartsProps) {
  return (
    <section aria-label="Spending charts" className="space-y-7 rounded-2xl border border-border/60 bg-card p-4 sm:p-6">
      <div className="grid gap-7">
        <div className="min-w-0">
          <h3 className="mb-4 text-sm font-semibold">Where it went</h3>
          <Donut categories={categories} selected={selectedCategory} onSelect={onSelectCategory} formatMoney={formatMoney} />
        </div>
        <div className="min-w-0">
          <h3 className="mb-4 text-sm font-semibold">Day by day</h3>
          {/* Keyed by month so a hovered day never carries over to another month. */}
          <DayBars key={ym} ym={ym} today={today} days={days} formatMoney={formatMoney} />
        </div>
      </div>
      <div className="border-t border-border/50 pt-6">
        <h3 className="mb-4 text-sm font-semibold">Last 6 months</h3>
        <TrendBars key={ym} ym={ym} trend={trend} formatMoney={formatMoney} />
      </div>
    </section>
  )
}
