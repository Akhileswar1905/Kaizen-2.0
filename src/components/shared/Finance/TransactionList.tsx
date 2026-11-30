import { useMemo, useState } from "react"
import { Pencil, Receipt, Search, SearchX, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyState } from "@/components/shared/Widgets/EmptyState"
import { cn } from "@/lib/utils"
import { categoryMeta, dayHeading, groupByDay, monthOf, type Transaction } from "@/lib/finance"
import type { NewTransaction } from "@/hooks/useFinance"
import { TransactionDialog } from "./TransactionDialog"

interface TransactionListProps {
  /** ALL entries; the month is filtered inside. */
  transactions: Transaction[]
  /** "yyyy-MM": only this month is listed. */
  ym: string
  today: Date
  formatMoney: (n: number) => string
  currencySymbol: string
  /** Set by the charts; shown as a removable chip. */
  categoryFilter: string | null
  onCategoryFilter: (category: string | null) => void
  onUpdate: (id: string, patch: Partial<NewTransaction>) => Promise<{ error: string | null }>
  /** The page shows the Undo toast itself. */
  onDelete: (id: string) => Promise<void>
}

type Kind = "all" | "expense" | "income"

const PAGE = 60

const KINDS: { value: Kind; label: string }[] = [
  { value: "all", label: "All" },
  { value: "expense", label: "Spent" },
  { value: "income", label: "Income" },
]

const POSITIVE = "text-emerald-600 dark:text-emerald-400"

/** One month of entries, grouped by day, with search and filters. */
export function TransactionList({
  transactions,
  ym,
  today,
  formatMoney,
  currencySymbol,
  categoryFilter,
  onCategoryFilter,
  onUpdate,
  onDelete,
}: TransactionListProps) {
  const [query, setQuery] = useState("")
  const [kind, setKind] = useState<Kind>("all")
  const [editing, setEditing] = useState<Transaction | null>(null)
  // How many rows to show; it starts over whenever the month or a filter changes.
  const viewKey = `${ym}|${kind}|${categoryFilter ?? ""}|${query.trim().toLowerCase()}`
  const [expanded, setExpanded] = useState<{ key: string; limit: number }>({ key: "", limit: PAGE })
  const limit = expanded.key === viewKey ? expanded.limit : PAGE

  const monthEntries = useMemo(() => transactions.filter((t) => monthOf(t.date) === ym), [transactions, ym])

  const categoryOptions = useMemo(() => {
    const names = new Set(monthEntries.map((t) => t.category))
    if (categoryFilter) names.add(categoryFilter)
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [monthEntries, categoryFilter])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return monthEntries.filter((t) => {
      if (kind !== "all" && t.type !== kind) return false
      if (categoryFilter && t.category !== categoryFilter) return false
      if (q && !t.title.toLowerCase().includes(q) && !t.category.toLowerCase().includes(q)) return false
      return true
    })
  }, [monthEntries, query, kind, categoryFilter])

  const totals = useMemo(() => {
    let spent = 0
    let income = 0
    for (const t of filtered) {
      if (t.type === "income") income += Number(t.amount)
      else spent += Number(t.amount)
    }
    return { spent, income }
  }, [filtered])

  // Groups cut down to the rows allowed so far.
  const groups = useMemo(() => {
    let left = limit
    const out: ReturnType<typeof groupByDay> = []
    for (const g of groupByDay(filtered)) {
      if (left <= 0) break
      out.push({ ...g, items: g.items.slice(0, left) })
      left -= g.items.length
    }
    return out
  }, [filtered, limit])

  const filtersActive = query.trim() !== "" || kind !== "all" || categoryFilter !== null

  function clearFilters() {
    setQuery("")
    setKind("all")
    onCategoryFilter(null)
  }

  return (
    <section aria-labelledby="transactions-heading" className="rounded-2xl border border-border/60 bg-card">
      <div className="flex flex-col gap-3 p-3 sm:p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="transactions-heading" className="text-sm font-semibold">
            Transactions{" "}
            <span className="font-normal tabular-nums text-muted-foreground">
              {filtersActive && monthEntries.length !== filtered.length ? `${filtered.length} of ${monthEntries.length}` : monthEntries.length}
            </span>
          </h2>
          {filtersActive && (
            <Button type="button" variant="link" size="sm" className="h-8 px-1 text-xs" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>

        {monthEntries.length > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search transactions by title or category"
                placeholder="Search"
                className="h-10 rounded-xl pl-9"
              />
            </div>
            <div className="flex gap-2">
              <div role="group" aria-label="Show" className="grid shrink-0 grid-cols-3 gap-0.5 rounded-xl bg-muted p-0.5">
                {KINDS.map((k) => (
                  <button
                    key={k.value}
                    type="button"
                    aria-pressed={kind === k.value}
                    onClick={() => setKind(k.value)}
                    className={cn(
                      "h-10 rounded-[10px] px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9",
                      kind === k.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
              <select
                value={categoryFilter ?? ""}
                onChange={(e) => onCategoryFilter(e.target.value || null)}
                aria-label="Filter by category"
                className="h-10 min-w-0 flex-1 rounded-xl border border-input bg-card px-2.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:w-40 sm:flex-none dark:bg-input/30 dark:[&>option]:bg-card"
              >
                <option value="">All categories</option>
                {categoryOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {categoryFilter && (
          <div>
            <button
              type="button"
              onClick={() => onCategoryFilter(null)}
              aria-label={`Remove the ${categoryFilter} filter`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border/60 bg-muted/50 pr-2 pl-2.5 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="size-2 rounded-full" style={{ backgroundColor: categoryMeta(categoryFilter, "expense").color }} aria-hidden="true" />
              {categoryFilter}
              <X className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {monthEntries.length === 0 ? (
        <EmptyState icon={Receipt} title="Nothing recorded this month" description={'Use the box above: type something like "Coffee 120" and press Enter.'} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={SearchX} title="No matches" description="Nothing in this month fits those filters." action={{ label: "Clear filters", onClick: clearFilters }} />
      ) : (
        <>
          <div>
            {groups.map((g) => {
              const net = g.income - g.spent
              return (
                <div key={g.date}>
                  <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-y border-border/40 bg-muted/60 px-3 py-1.5 text-xs backdrop-blur sm:px-4">
                    <h3 className="font-medium text-muted-foreground">{dayHeading(g.date, today)}</h3>
                    <span className={cn("tabular-nums", net > 0 ? POSITIVE : "text-muted-foreground")}>
                      {net > 0 ? "+" : net < 0 ? "-" : ""}
                      {formatMoney(Math.abs(net))}
                    </span>
                  </div>
                  <ul className="px-1.5 py-1 sm:px-2.5">
                    {g.items.map((t) => (
                      <Row key={t.id} t={t} formatMoney={formatMoney} onEdit={() => setEditing(t)} onDelete={() => void onDelete(t.id)} />
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>

          <div className="flex flex-col items-center gap-2 border-t border-border/40 p-3 text-xs text-muted-foreground sm:flex-row sm:justify-between sm:px-4">
            <p className="tabular-nums">
              {filtered.length} {filtered.length === 1 ? "entry" : "entries"} · Spent {formatMoney(totals.spent)} · Income {formatMoney(totals.income)}
            </p>
            {filtered.length > limit && (
              <Button type="button" variant="outline" className="h-10 rounded-xl px-4 text-xs sm:h-8" onClick={() => setExpanded({ key: viewKey, limit: limit + PAGE })}>
                Show more ({filtered.length - limit} left)
              </Button>
            )}
          </div>
        </>
      )}

      <TransactionDialog transaction={editing} currencySymbol={currencySymbol} onClose={() => setEditing(null)} onSave={onUpdate} />
    </section>
  )
}

function Row({ t, formatMoney, onEdit, onDelete }: { t: Transaction; formatMoney: (n: number) => string; onEdit: () => void; onDelete: () => void }) {
  const meta = categoryMeta(t.category, t.type)
  const Icon = meta.icon
  const income = t.type === "income"
  // Quiet on hover-capable screens until the row is hovered or focused; always there on touch.
  const reveal = "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100"
  return (
    <li className="group flex items-center rounded-xl hover:bg-muted/50">
      {/* The pencil is the keyboard route; the row itself is a bigger target for mouse and touch. */}
      <div className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 pl-2" onClick={onEdit}>
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-full"
          style={{ backgroundColor: `color-mix(in oklch, ${meta.color} 18%, transparent)`, color: meta.color }}
          aria-hidden="true"
        >
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{t.title}</p>
          <p className="truncate text-xs text-muted-foreground">{meta.name}</p>
        </div>
        <p className={cn("shrink-0 text-sm font-semibold tabular-nums", income && POSITIVE)}>
          <span className="sr-only">{income ? "Income " : "Spent "}</span>
          {income ? "+" : "-"}
          {formatMoney(Number(t.amount))}
        </p>
      </div>
      <div className="flex shrink-0 items-center">
        <Button type="button" variant="ghost" size="icon" aria-label={`Edit ${t.title}`} className={cn("size-10 rounded-xl text-muted-foreground sm:size-8", reveal)} onClick={onEdit}>
          <Pencil aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Delete ${t.title}`}
          className={cn("size-10 rounded-xl text-muted-foreground hover:text-destructive sm:size-8", reveal)}
          onClick={onDelete}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
    </li>
  )
}
