import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { BookOpen, ChevronLeft, ChevronRight, Loader2, Undo2, Wallet, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useWorkspace } from "@/contexts/WorkspaceContext"
import { useFinance, type NewTransaction } from "@/hooks/useFinance"
import { useToday } from "@/hooks/useToday"
import {
  budgetLines,
  categoryTotals,
  currentMonth,
  dailyTotals,
  monthInsights,
  monthLabel,
  monthOf,
  monthlyTrend,
  shiftMonth,
  summarizeMonth,
  type Transaction,
} from "@/lib/finance"
import { MoneyOverview } from "../Finance/MoneyOverview"
import { QuickAdd } from "../Finance/QuickAdd"
import { BudgetPanel } from "../Finance/BudgetPanel"
import { SpendingCharts } from "../Finance/SpendingCharts"
import { TransactionList } from "../Finance/TransactionList"
import { VarsityTracker } from "../Finance/FinanceCourse"

type Tab = "money" | "learn"

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

/**
 * Finance: one connected "Money" view for the month you pick (what came in,
 * what went out, how the budgets are doing, where it went, every entry),
 * plus the Varsity course under "Learn".
 */
export function FinanceView({ initialTab = "expenses" }: { initialTab?: "income" | "expenses" | "courses" }) {
  const today = useToday()
  const { formatMoney, currencySymbol } = useWorkspace()
  const finance = useFinance()
  const [tab, setTab] = useState<Tab>(initialTab === "courses" ? "learn" : "money")
  const [ym, setYm] = useState(() => currentMonth(today))
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [focusSignal, setFocusSignal] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [undo, setUndo] = useState<{ row: Transaction; id: number } | null>(null)
  const undoTimer = useRef(0)
  const thisMonth = currentMonth(today)

  const goToMonth = (next: string) => {
    setYm(next)
    setCategoryFilter(null)
  }

  // "n" jumps to the quick-add box, from anywhere on the page.
  useEffect(() => {
    if (tab !== "money") return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "n" || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      window.scrollTo({ top: 0, behavior: "smooth" })
      setFocusSignal((n) => n + 1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [tab])

  useEffect(() => () => window.clearTimeout(undoTimer.current), [])

  const { transactions, limits } = finance
  const summary = useMemo(() => summarizeMonth(transactions, ym), [transactions, ym])
  const previous = useMemo(() => summarizeMonth(transactions, shiftMonth(ym, -1)), [transactions, ym])
  const categories = useMemo(() => categoryTotals(transactions, ym), [transactions, ym])
  const days = useMemo(() => dailyTotals(transactions, ym), [transactions, ym])
  const trend = useMemo(() => monthlyTrend(transactions, ym, 6), [transactions, ym])
  const budget = useMemo(() => budgetLines(transactions, limits, ym), [transactions, limits, ym])
  const insights = useMemo(
    () => monthInsights({ ym, today, txs: transactions, budget, format: formatMoney }),
    [ym, today, transactions, budget, formatMoney]
  )
  const unbudgeted = useMemo(() => {
    const has = new Set(budget.map((b) => b.category))
    return categories.filter((c) => !has.has(c.category)).map((c) => ({ category: c.category, spent: c.total }))
  }, [categories, budget])
  const previousYm = shiftMonth(ym, -1)
  const canCopyFromLast = useMemo(() => {
    const have = new Set(limits.filter((l) => monthOf(l.month_start) === ym).map((l) => l.category))
    return limits.some((l) => monthOf(l.month_start) === previousYm && !have.has(l.category))
  }, [limits, ym, previousYm])

  const addEntry = useCallback(
    async (input: NewTransaction) => {
      const result = await finance.addTransaction(input)
      // An entry for another month would vanish from view, so follow it there.
      if (!result.error && monthOf(input.date) !== ym) goToMonth(monthOf(input.date))
      return { error: result.error }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [finance.addTransaction, ym]
  )

  const deleteEntry = useCallback(
    async (id: string) => {
      const result = await finance.removeTransaction(id)
      if (result.error || !result.removed) {
        setNotice(result.error)
        return
      }
      window.clearTimeout(undoTimer.current)
      setUndo({ row: result.removed, id: Date.now() })
      undoTimer.current = window.setTimeout(() => setUndo(null), 8000)
    },
    [finance]
  )

  const undoDelete = async () => {
    if (!undo) return
    const { row } = undo
    window.clearTimeout(undoTimer.current)
    setUndo(null)
    const result = await finance.restoreTransaction(row)
    if (result.error) setNotice(result.error)
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-border/60 pb-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="kaizen-page-heading-icon"><Wallet /></div>
          <div className="min-w-0">
            <h1 className="kaizen-page-heading-title">Finance</h1>
            <p className="kaizen-page-heading-description">Where your money comes from and where it goes</p>
          </div>
        </div>
        {tab === "money" && (
          <div className="flex items-center gap-1.5" role="group" aria-label="Month">
            <Button type="button" variant="outline" size="icon" className="h-9 w-9 rounded-xl" onClick={() => goToMonth(shiftMonth(ym, -1))} aria-label="Previous month">
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </Button>
            <span className="min-w-[8.5rem] text-center text-sm font-bold tabular-nums" aria-live="polite">{monthLabel(ym)}</span>
            <Button type="button" variant="outline" size="icon" className="h-9 w-9 rounded-xl" onClick={() => goToMonth(shiftMonth(ym, 1))} disabled={ym >= shiftMonth(thisMonth, 1)} aria-label="Next month">
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Button>
            {ym !== thisMonth && (
              <Button type="button" variant="ghost" size="sm" className="rounded-xl text-xs font-bold" onClick={() => goToMonth(thisMonth)}>
                This month
              </Button>
            )}
          </div>
        )}
      </header>

      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} className="w-full">
        <TabsList className="mb-5 grid h-auto w-full max-w-xs grid-cols-2">
          <TabsTrigger value="money" className="flex gap-2"><Wallet className="h-4 w-4" aria-hidden /> Money</TabsTrigger>
          <TabsTrigger value="learn" className="flex gap-2"><BookOpen className="h-4 w-4" aria-hidden /> Learn</TabsTrigger>
        </TabsList>

        <TabsContent value="money" className="mt-0 space-y-5">
          {notice && (
            <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm font-semibold text-destructive">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="shrink-0 rounded p-0.5 hover:bg-destructive/10">
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          )}
          {finance.loadError && (
            <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm font-semibold text-destructive">
              {finance.loadError}
            </div>
          )}

          <QuickAdd
            today={today}
            currencySymbol={currencySymbol}
            formatMoney={formatMoney}
            onAdd={addEntry}
            focusSignal={focusSignal}
            initialType={initialTab === "income" ? "income" : "expense"}
          />

          {finance.loading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-border/60 bg-card p-10 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading your money…
            </div>
          ) : (
            <>
              <MoneyOverview ym={ym} today={today} summary={summary} previous={previous} budget={budget} insights={insights} formatMoney={formatMoney} />

              <div className="grid gap-5 lg:grid-cols-2">
                <BudgetPanel
                  ym={ym}
                  today={today}
                  lines={budget}
                  unbudgeted={unbudgeted}
                  canCopyFromLast={canCopyFromLast}
                  previousLabel={monthLabel(previousYm).split(" ")[0]}
                  currencySymbol={currencySymbol}
                  formatMoney={formatMoney}
                  onSetBudget={(category, amount) => finance.setBudget(category, ym, amount)}
                  onRemoveBudget={finance.removeBudget}
                  onCopyFromLast={() => finance.copyBudgets(previousYm, ym)}
                />
                <SpendingCharts
                  ym={ym}
                  today={today}
                  categories={categories}
                  days={days}
                  trend={trend}
                  selectedCategory={categoryFilter}
                  onSelectCategory={setCategoryFilter}
                  formatMoney={formatMoney}
                />
              </div>

              <TransactionList
                transactions={transactions}
                ym={ym}
                today={today}
                formatMoney={formatMoney}
                currencySymbol={currencySymbol}
                categoryFilter={categoryFilter}
                onCategoryFilter={setCategoryFilter}
                onUpdate={finance.updateTransaction}
                onDelete={deleteEntry}
              />
            </>
          )}
        </TabsContent>

        <TabsContent value="learn" className="mt-0">
          <VarsityTracker />
        </TabsContent>
      </Tabs>

      {undo && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-xl border border-border/70 bg-card px-4 py-2.5 text-sm shadow-xl animate-in fade-in slide-in-from-bottom-2"
        >
          <span className="max-w-[16rem] truncate font-semibold">Deleted “{undo.row.title}”</span>
          <button
            type="button"
            onClick={() => void undoDelete()}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-bold text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Undo2 className="h-4 w-4" aria-hidden /> Undo
          </button>
        </div>
      )}
    </div>
  )
}
