import { useId, useState, type FormEvent } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { categoriesFor, categoryMeta, type Transaction } from "@/lib/finance"
import type { NewTransaction } from "@/hooks/useFinance"

interface TransactionDialogProps {
  /** null = closed */
  transaction: Transaction | null
  currencySymbol: string
  onClose: () => void
  onSave: (id: string, patch: Partial<NewTransaction>) => Promise<{ error: string | null }>
}

/** Edit an entry's title, amount, category and date. The type stays as it was. */
export function TransactionDialog({ transaction, currencySymbol, onClose, onSave }: TransactionDialogProps) {
  return (
    <Dialog open={transaction !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit entry</DialogTitle>
          <DialogDescription className="sr-only">Change the details of this entry, then save.</DialogDescription>
        </DialogHeader>
        {/* Keyed so each entry starts from its own values. */}
        {transaction && <EditForm key={transaction.id} transaction={transaction} currencySymbol={currencySymbol} onClose={onClose} onSave={onSave} />}
      </DialogContent>
    </Dialog>
  )
}

function EditForm({
  transaction,
  currencySymbol,
  onClose,
  onSave,
}: {
  transaction: Transaction
  currencySymbol: string
  onClose: () => void
  onSave: TransactionDialogProps["onSave"]
}) {
  const [title, setTitle] = useState(transaction.title)
  const [amount, setAmount] = useState(String(transaction.amount))
  const [category, setCategory] = useState(transaction.category)
  const [date, setDate] = useState(transaction.date)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ids = { title: useId(), amount: useId(), date: useId() }

  // Older entries may hold a category that is not in the list any more.
  const categories = categoriesFor(transaction.type)
  const options = categories.some((c) => c.name === transaction.category)
    ? categories
    : [categoryMeta(transaction.category, transaction.type), ...categories]

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    const value = Number(amount.replace(/,/g, ""))
    if (!title.trim()) return setError("Add a title")
    if (!Number.isFinite(value) || value <= 0) return setError("Add an amount")
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Choose a date")
    setSaving(true)
    setError(null)
    const result = await onSave(transaction.id, {
      title: title.trim(),
      amount: Math.round(value * 100) / 100,
      category,
      date,
    })
    setSaving(false)
    if (result.error) setError(result.error)
    else onClose()
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <div className="grid gap-1.5">
        <label htmlFor={ids.title} className="text-xs font-medium text-muted-foreground">
          Title
        </label>
        <Input
          id={ids.title}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value)
            setError(null)
          }}
          autoComplete="off"
          className="h-10 rounded-xl"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <label htmlFor={ids.amount} className="text-xs font-medium text-muted-foreground">
            Amount ({currencySymbol})
          </label>
          <Input
            id={ids.amount}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value.replace(/[^\d.,]/g, ""))
              setError(null)
            }}
            inputMode="decimal"
            autoComplete="off"
            className="h-10 rounded-xl tabular-nums"
          />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={ids.date} className="text-xs font-medium text-muted-foreground">
            Date
          </label>
          <Input
            id={ids.date}
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value)
              setError(null)
            }}
            className="h-10 rounded-xl"
          />
        </div>
      </div>

      <div className="grid gap-1.5">
        <span id={`${ids.title}-cat`} className="text-xs font-medium text-muted-foreground">
          Category
        </span>
        <div role="group" aria-labelledby={`${ids.title}-cat`} className="flex flex-wrap gap-1.5">
          {options.map((c) => {
            const active = category === c.name
            const Icon = c.icon
            return (
              <button
                key={c.name}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(c.name)}
                style={active ? { borderColor: c.color, backgroundColor: `color-mix(in oklch, ${c.color} 18%, transparent)` } : undefined}
                className={cn(
                  "inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-8",
                  active ? "text-foreground" : "border-border/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-3.5" style={{ color: c.color }} aria-hidden="true" />
                {c.name}
              </button>
            )
          })}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="h-10 rounded-xl px-4" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" className="h-10 rounded-xl px-5" disabled={saving}>
          {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save
        </Button>
      </div>
    </form>
  )
}
