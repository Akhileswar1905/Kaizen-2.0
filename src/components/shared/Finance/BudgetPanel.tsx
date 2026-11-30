import { useEffect, useId, useRef, useState, type ComponentProps, type FormEvent, type MouseEvent } from "react"
import { Check, Copy, PiggyBank, Plus, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EmptyState } from "@/components/shared/Widgets/EmptyState"
import { cn } from "@/lib/utils"
import { EXPENSE_CATEGORIES, categoryMeta, monthLabel, type BudgetLine, type BudgetState } from "@/lib/finance"

type Result = { error: string | null }

type BudgetPanelProps = {
  ym: string
  today: Date
  lines: BudgetLine[]
  unbudgeted: { category: string; spent: number }[]
  canCopyFromLast: boolean
  previousLabel: string
  currencySymbol: string
  formatMoney: (n: number) => string
  onSetBudget: (category: string, amount: number) => Promise<Result>
  onRemoveBudget: (limitId: string) => Promise<Result>
  onCopyFromLast: () => Promise<{ error: string | null; copied: number }>
}

const BAR: Record<BudgetState, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  over: "bg-destructive",
}

const TEXT: Record<BudgetState, string> = {
  ok: "text-muted-foreground",
  warn: "text-amber-600 dark:text-amber-400",
  over: "text-destructive",
}

/** Turn what someone typed into a positive amount, or null. */
function parseAmount(raw: string): number | null {
  const n = Number(raw.replace(/[,\s]/g, ""))
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.round(n * 100) / 100
}

const plain = (n: number) => String(Math.round(n * 100) / 100)

function CategoryTile({ category }: { category: string }) {
  const meta = categoryMeta(category)
  const Icon = meta.icon
  return (
    <span
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
      style={{ backgroundColor: `color-mix(in oklch, ${meta.color} 22%, transparent)`, color: meta.color }}
      aria-hidden="true"
    >
      <Icon className="h-4 w-4" />
    </span>
  )
}

/** An amount field with the currency symbol sitting inside it. */
function AmountInput({ symbol, className, ...props }: { symbol: string } & Omit<ComponentProps<"input">, "type">) {
  return (
    <span className={cn("relative block", className)}>
      <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground" aria-hidden="true">
        {symbol}
      </span>
      <Input type="text" inputMode="decimal" autoComplete="off" className="h-10 text-right tabular-nums" style={{ paddingLeft: `${0.9 + symbol.length * 0.6}rem` }} {...props} />
    </span>
  )
}

/**
 * Edits one limit in place. Enter or blur saves, Esc cancels. It looks after
 * its own busy and error state so a failed save keeps the number on screen.
 */
function LimitEditor({
  label,
  initial,
  symbol,
  onSave,
  onClose,
}: {
  label: string
  initial: number | null
  symbol: string
  onSave: (amount: number) => Promise<Result>
  /** `refocus` is true when the keyboard closed it, so focus goes back to the trigger. */
  onClose: (refocus: boolean) => void
}) {
  const [draft, setDraft] = useState(initial === null ? "" : plain(initial))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Stops Enter, then the blur that follows it, from saving twice.
  const settled = useRef(false)
  const errorId = useId()

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  async function commit(refocus: boolean) {
    if (settled.current) return
    if (draft.trim() === "") {
      settled.current = true
      onClose(refocus)
      return
    }
    const amount = parseAmount(draft)
    if (amount === null) {
      setError("Enter an amount above zero.")
      return
    }
    if (initial !== null && amount === initial) {
      settled.current = true
      onClose(refocus)
      return
    }
    settled.current = true
    setBusy(true)
    setError(null)
    const res = await onSave(amount)
    if (res.error) {
      settled.current = false
      setBusy(false)
      setError(res.error)
      inputRef.current?.focus()
      return
    }
    onClose(refocus)
  }

  function cancel(refocus: boolean) {
    if (settled.current) return
    settled.current = true
    onClose(refocus)
  }

  // Keep the buttons from stealing focus, which would trigger a blur-save.
  const keepFocus = (e: MouseEvent) => e.preventDefault()

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <AmountInput
          symbol={symbol}
          className="w-32"
          ref={inputRef}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={draft}
          disabled={busy}
          onChange={(e) => {
            setDraft(e.target.value)
            if (error) setError(null)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              void commit(true)
            } else if (e.key === "Escape") {
              e.preventDefault()
              cancel(true)
            }
          }}
          onBlur={() => void commit(false)}
        />
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="Save" disabled={busy} onMouseDown={keepFocus} onClick={() => void commit(true)}>
          <Check />
        </Button>
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="Cancel" disabled={busy} onMouseDown={keepFocus} onClick={() => cancel(true)}>
          <X />
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function BudgetRow({ line, symbol, formatMoney, onSet, onRemove }: { line: BudgetLine; symbol: string; formatMoney: (n: number) => string; onSet: BudgetPanelProps["onSetBudget"]; onRemove: BudgetPanelProps["onRemoveBudget"] }) {
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const finite = Number.isFinite(line.ratio)
  const pct = finite ? Math.round(line.ratio * 100) : null
  const width = finite ? Math.min(1, line.ratio) * 100 : 100

  async function remove() {
    setRemoving(true)
    setError(null)
    const res = await onRemove(line.limitId)
    if (res.error) {
      setError(res.error)
      setRemoving(false)
    }
  }

  function close(refocus: boolean) {
    setEditing(false)
    if (refocus) requestAnimationFrame(() => triggerRef.current?.focus())
  }

  return (
    <li className={cn("rounded-2xl border border-border/50 bg-background/40 p-3.5", removing && "opacity-60")}>
      <div className="flex items-center gap-3">
        <CategoryTile category={line.category} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{line.category}</p>
          <div className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground tabular-nums">
            {editing ? (
              <>
                <span>{formatMoney(line.spent)} of</span>
                <LimitEditor label={`New ${line.category} budget`} initial={line.limit} symbol={symbol} onSave={(n) => onSet(line.category, n)} onClose={close} />
              </>
            ) : (
              <>
                <span>{formatMoney(line.spent)} of</span>
                <button
                  ref={triggerRef}
                  type="button"
                  disabled={removing}
                  onClick={() => setEditing(true)}
                  aria-label={`Change the ${line.category} budget, now ${formatMoney(line.limit)}`}
                  title="Click to change"
                  className="-my-2 inline-flex min-h-10 items-center rounded-md px-1 font-medium text-foreground underline decoration-muted-foreground/50 decoration-dotted underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                >
                  {formatMoney(line.limit)}
                </button>
              </>
            )}
          </div>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground hover:text-destructive" aria-label={`Remove the ${line.category} budget`} disabled={removing || editing} onClick={() => void remove()}>
          <Trash2 />
        </Button>
      </div>

      <div
        role="progressbar"
        aria-label={`${line.category} budget used`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, pct ?? 100)}
        aria-valuetext={`${pct === null ? "Over" : `${pct}%`} used`}
        className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className={cn("h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500", BAR[line.state])} style={{ width: `${width}%` }} />
      </div>
      <p className="mt-1.5 flex justify-between gap-2 text-xs tabular-nums">
        <span className="text-muted-foreground">{pct === null ? "No limit set" : `${pct}% used`}</span>
        <span className={cn("font-medium", TEXT[line.state])}>{line.remaining >= 0 ? `${formatMoney(line.remaining)} left` : `${formatMoney(-line.remaining)} over`}</span>
      </p>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-destructive">
          {error}
        </p>
      )}
    </li>
  )
}

function UnbudgetedRow({ category, spent, symbol, formatMoney, onSet }: { category: string; spent: number; symbol: string; formatMoney: (n: number) => string; onSet: BudgetPanelProps["onSetBudget"] }) {
  const [editing, setEditing] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  function close(refocus: boolean) {
    setEditing(false)
    if (refocus) requestAnimationFrame(() => triggerRef.current?.focus())
  }

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-1 py-1.5">
      <CategoryTile category={category} />
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">
        <span className="font-medium text-foreground/80">{category}</span>
        <span className="tabular-nums"> · {formatMoney(spent)} spent</span>
        <span> · No budget</span>
      </p>
      {editing ? (
        <div className="basis-full pl-12">
          <LimitEditor label={`${category} budget`} initial={null} symbol={symbol} onSave={(n) => onSet(category, n)} onClose={close} />
        </div>
      ) : (
        <Button ref={triggerRef} type="button" variant="outline" size="sm" className="h-10 rounded-lg px-3" aria-label={`Set a budget for ${category}`} onClick={() => setEditing(true)}>
          Set budget
        </Button>
      )}
    </li>
  )
}

function AddBudget({ available, symbol, onSet, onAdded }: { available: string[]; symbol: string; onSet: BudgetPanelProps["onSetBudget"]; onAdded: (category: string) => void }) {
  const [category, setCategory] = useState("")
  const [amount, setAmount] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const categoryId = useId()
  const amountId = useId()

  // The chosen category stops being valid once it has a budget.
  const chosen = available.includes(category) ? category : ""

  async function submit(e: FormEvent) {
    e.preventDefault()
    const n = parseAmount(amount)
    if (!chosen || n === null) {
      setError(!chosen ? "Choose a category first." : "Enter an amount above zero.")
      return
    }
    setBusy(true)
    setError(null)
    const res = await onSet(chosen, n)
    setBusy(false)
    if (res.error) {
      setError(res.error)
      return
    }
    setAmount("")
    setCategory("")
    onAdded(chosen)
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate aria-label="Add a budget">
      <p className="mb-2 text-xs font-medium text-muted-foreground">Add a budget</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 sm:flex-1">
          <label htmlFor={categoryId} className="sr-only">
            Category
          </label>
          <Select value={chosen} onValueChange={(v) => { setCategory(v); setError(null) }} disabled={busy}>
            <SelectTrigger id={categoryId} className="w-full data-[size=default]:h-10">
              <SelectValue placeholder="Choose a category" />
            </SelectTrigger>
            <SelectContent>
              {available.map((name) => {
                const Icon = categoryMeta(name).icon
                return (
                  <SelectItem key={name} value={name}>
                    <Icon className="h-4 w-4" style={{ color: categoryMeta(name).color }} aria-hidden="true" />
                    {name}
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-2">
          <label htmlFor={amountId} className="sr-only">
            Monthly limit
          </label>
          <AmountInput id={amountId} symbol={symbol} className="min-w-0 flex-1 sm:w-36 sm:flex-none" placeholder="Monthly limit" value={amount} disabled={busy} onChange={(e) => { setAmount(e.target.value); setError(null) }} />
          <Button type="submit" className="h-10 gap-1.5 px-3.5" disabled={busy}>
            <Plus />
            Add
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

export function BudgetPanel({ ym, lines, unbudgeted, canCopyFromLast, previousLabel, currencySymbol, formatMoney, onSetBudget, onRemoveBudget, onCopyFromLast }: BudgetPanelProps) {
  const [copying, setCopying] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)
  const [note, setNote] = useState("")
  const headingId = useId()

  const budgeted = new Set(lines.map((l) => l.category))
  const available = EXPENSE_CATEGORIES.map((c) => c.name).filter((name) => !budgeted.has(name))
  const nothingYet = lines.length === 0 && unbudgeted.length === 0 && !canCopyFromLast

  async function copy() {
    setCopying(true)
    setCopyError(null)
    setNote("")
    const res = await onCopyFromLast()
    setCopying(false)
    if (res.error) setCopyError(res.error)
    else setNote(res.copied > 0 ? `Copied ${res.copied} ${res.copied === 1 ? "budget" : "budgets"}` : "Nothing new to copy")
  }

  return (
    <section aria-labelledby={headingId} className="space-y-5 rounded-2xl border border-border/60 bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div>
          <h2 id={headingId} className="text-sm font-semibold">
            Budgets
          </h2>
          <p className="text-xs text-muted-foreground">Monthly limits for {monthLabel(ym)}. Click a limit to change it.</p>
        </div>
        {canCopyFromLast && (
          <Button type="button" variant="outline" className="h-10 gap-1.5 rounded-lg px-3" disabled={copying} onClick={() => void copy()}>
            <Copy />
            Copy {previousLabel}'s budgets
          </Button>
        )}
      </div>

      {/* Confirmations are read out here; errors use role="alert" below. */}
      <p aria-live="polite" className={cn("text-xs text-emerald-600 dark:text-emerald-400", !note && "sr-only")}>
        {note}
      </p>
      {copyError && (
        <p role="alert" className="text-xs text-destructive">
          {copyError}
        </p>
      )}

      {nothingYet && (
        <EmptyState compact icon={PiggyBank} title="No budgets yet" description="A budget is the most you plan to spend on something in a month. Pick a category and set one to see how you are pacing." />
      )}

      {lines.length > 0 && (
        <ul className="space-y-2.5" aria-label="Your budgets">
          {lines.map((line) => (
            <BudgetRow key={line.limitId} line={line} symbol={currencySymbol} formatMoney={formatMoney} onSet={onSetBudget} onRemove={onRemoveBudget} />
          ))}
        </ul>
      )}

      {unbudgeted.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Unbudgeted spending</p>
          <ul className="space-y-0.5">
            {unbudgeted.map((u) => (
              <UnbudgetedRow key={u.category} category={u.category} spent={u.spent} symbol={currencySymbol} formatMoney={formatMoney} onSet={onSetBudget} />
            ))}
          </ul>
        </div>
      )}

      {available.length > 0 && <AddBudget available={available} symbol={currencySymbol} onSet={onSetBudget} onAdded={(c) => setNote(`Added a ${c} budget`)} />}
    </section>
  )
}
