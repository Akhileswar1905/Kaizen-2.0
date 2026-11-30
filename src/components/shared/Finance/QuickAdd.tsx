import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { format, parseISO } from "date-fns"
import { CalendarDays, Check, Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import {
  categoriesFor,
  dateKey,
  dayHeading,
  parseQuickEntry,
  type TransactionType,
} from "@/lib/finance"
import type { NewTransaction } from "@/hooks/useFinance"

interface QuickAddProps {
  today: Date
  currencySymbol: string
  formatMoney: (n: number) => string
  onAdd: (input: NewTransaction) => Promise<{ error: string | null }>
  /** Changing this number focuses the text box (the page's "n" shortcut / "Add" button). */
  focusSignal?: number
  /** Opens in this mode (the dashboard's "Add income" shortcut). */
  initialType?: TransactionType
}

const TYPES: { value: TransactionType; label: string }[] = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
]

/** Used when nothing in the text hints at a category and none was picked. */
const fallbackCategory = (type: TransactionType) => (type === "income" ? "Other" : "General")

/**
 * The fastest way to record money: type a sentence ("Coffee 120"), see what was
 * understood, press Enter. Amount, category and date can still be set by hand;
 * anything set by hand wins over what the sentence says.
 */
export function QuickAdd({ today, currencySymbol, formatMoney, onAdd, focusSignal, initialType }: QuickAddProps) {
  const [type, setType] = useState<TransactionType>(initialType ?? "expense")
  const [seenInitialType, setSeenInitialType] = useState(initialType)
  const [text, setText] = useState("")
  const [amountInput, setAmountInput] = useState("")
  const [amountByHand, setAmountByHand] = useState(false)
  const [pickedCategory, setPickedCategory] = useState<string | null>(null)
  const [pickedDate, setPickedDate] = useState<Date | null>(null)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<{ text: string } | null>(null)
  const textRef = useRef<HTMLInputElement>(null)

  // Switch mode when the page asks for one (adjusting state during render, no effect needed).
  if (initialType !== seenInitialType) {
    setSeenInitialType(initialType)
    if (initialType && initialType !== type) {
      setType(initialType)
      setPickedCategory(null)
    }
  }

  useEffect(() => {
    if (focusSignal) textRef.current?.focus()
  }, [focusSignal])

  // The confirmation fades out on its own.
  useEffect(() => {
    if (!confirmation) return
    const timer = setTimeout(() => setConfirmation(null), 4000)
    return () => clearTimeout(timer)
  }, [confirmation])

  const parsed = useMemo(() => parseQuickEntry(text, type, today), [text, type, today])

  const amountText = amountByHand ? amountInput : parsed.amount !== null ? String(parsed.amount) : ""
  const category = pickedCategory ?? parsed.category
  // Follow "today" (it can change at midnight) unless a date was chosen.
  const date = pickedDate ?? (parsed.date ? parseISO(parsed.date) : today)
  const dateStr = dateKey(date)
  const isToday = dateStr === dateKey(today)
  const isYesterday = !isToday && dayHeading(dateStr, today) === "Yesterday"

  const amountValue = Number(amountText.replace(/,/g, ""))
  const amountOk = Number.isFinite(amountValue) && amountValue > 0
  const title = parsed.title || category || ""

  function changeType(next: TransactionType) {
    if (next === type) return
    setType(next)
    setPickedCategory(null)
    setError(null)
  }

  function pickDate(d: Date | null) {
    setPickedDate(d)
    setError(null)
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (saving) return
    if (!amountOk) {
      setError("Add an amount")
      return
    }
    if (!title) {
      setError("Add a title, or pick a category")
      return
    }
    setSaving(true)
    setError(null)
    const amount = Math.round(amountValue * 100) / 100
    const result = await onAdd({ title, amount, category: category ?? fallbackCategory(type), type, date: dateStr })
    setSaving(false)
    if (result.error) {
      setError(result.error)
      return
    }
    setConfirmation({ text: `Added ${title} · ${formatMoney(amount)}` })
    setText("")
    setAmountInput("")
    setAmountByHand(false)
    setPickedCategory(null)
    setPickedDate(null)
    textRef.current?.focus()
  }

  const showUnderstood = text.trim() !== "" || amountText !== ""
  const understood = [
    parsed.title || null,
    amountOk ? formatMoney(amountValue) : null,
    category ?? (showUnderstood ? fallbackCategory(type) : null),
    dayHeading(dateStr, today),
  ].filter(Boolean)

  return (
    <form onSubmit={submit} noValidate className="rounded-2xl border border-border/60 bg-card p-3 sm:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div role="group" aria-label="Entry type" className="grid shrink-0 grid-cols-2 gap-0.5 rounded-xl bg-muted p-0.5">
          {TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={type === t.value}
              onClick={() => changeType(t.value)}
              className={cn(
                "h-10 rounded-[10px] px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9",
                type === t.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <Input
          ref={textRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setError(null)
          }}
          aria-label="What was it? Describe the entry"
          placeholder={'Coffee 120 — or "salary 50k"'}
          autoComplete="off"
          className="h-10 flex-1 rounded-xl text-base sm:h-10"
        />

        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1 sm:w-32 sm:flex-none">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground"
            >
              {currencySymbol}
            </span>
            <Input
              value={amountText}
              onChange={(e) => {
                const v = e.target.value.replace(/[^\d.,]/g, "")
                setAmountInput(v)
                // Clearing the box hands control back to the sentence.
                setAmountByHand(v !== "")
                setError(null)
              }}
              inputMode="decimal"
              aria-label={`Amount in ${currencySymbol}`}
              aria-invalid={error === "Add an amount" || undefined}
              placeholder="0"
              autoComplete="off"
              style={{ paddingLeft: `${0.75 + currencySymbol.length * 0.6 + 0.35}rem` }}
              className="h-10 rounded-xl text-base tabular-nums sm:h-10"
            />
          </div>
          <Button type="submit" disabled={saving} className="h-10 rounded-xl px-5 sm:h-10">
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
            Add
            <span className="sr-only">{saving ? " (saving)" : ""}</span>
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div
          role="group"
          aria-label="Category"
          className="-mx-1 flex min-w-0 gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] sm:flex-1 sm:flex-wrap sm:overflow-visible sm:pb-0 [&::-webkit-scrollbar]:hidden"
        >
          {categoriesFor(type).map((c) => {
            const active = category === c.name
            const Icon = c.icon
            return (
              <button
                key={c.name}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  // Tapping the chosen chip again hands the choice back to the sentence.
                  setPickedCategory(pickedCategory === c.name ? null : c.name)
                  setError(null)
                }}
                style={active ? { borderColor: c.color, backgroundColor: `color-mix(in oklch, ${c.color} 18%, transparent)` } : undefined}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-8",
                  active ? "text-foreground" : "border-border/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-3.5" style={{ color: c.color }} aria-hidden="true" />
                {c.name}
              </button>
            )
          })}
        </div>

        <div role="group" aria-label="Date" className="flex shrink-0 items-center gap-1.5">
          <DatePill active={isToday} onClick={() => pickDate(null)}>
            Today
          </DatePill>
          <DatePill
            active={isYesterday}
            onClick={() => {
              const d = new Date(today)
              d.setDate(d.getDate() - 1)
              pickDate(d)
            }}
          >
            Yesterday
          </DatePill>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`Pick another date. Chosen date: ${format(date, "d MMMM yyyy")}`}
                className={cn(
                  "inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-8",
                  !isToday && !isYesterday
                    ? "border-primary/50 bg-primary/10 text-foreground"
                    : "border-border/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <CalendarDays className="size-3.5" aria-hidden="true" />
                {!isToday && !isYesterday ? format(date, "d MMM") : "Other"}
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto border-border/50 p-0">
              <Calendar
                mode="single"
                selected={date}
                defaultMonth={date}
                onSelect={(d) => {
                  if (!d) return
                  pickDate(d)
                  setCalendarOpen(false)
                }}
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <div className="mt-2 min-h-5 text-xs">
        {error && (
          <p role="alert" className="font-medium text-destructive">
            {error}
          </p>
        )}
        <p aria-live="polite" className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
          {confirmation && !error && (
            <>
              <Check className="size-3.5" aria-hidden="true" />
              {confirmation.text}
            </>
          )}
        </p>
        {!error && !confirmation && (
          <p className="truncate text-muted-foreground">
            {showUnderstood ? understood.join(" · ") : "Type it like a sentence, then press Enter."}
          </p>
        )}
      </div>
    </form>
  )
}

function DatePill({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-10 rounded-full border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-8",
        active ? "border-primary/50 bg-primary/10 text-foreground" : "border-border/60 text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
    >
      {children}
    </button>
  )
}
