import {
  Banknote,
  BookOpen,
  Briefcase,
  Bus,
  Clapperboard,
  Coffee,
  Gift,
  HeartPulse,
  Home,
  Landmark,
  Plane,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react"
import { addMonths, format, getDaysInMonth, parseISO, startOfMonth, subDays } from "date-fns"

/**
 * Money logic for the Finance page: categories, month maths, summaries,
 * insights and the "type it like a sentence" quick entry. Pure functions, no
 * React, so they are easy to reason about and test.
 *
 * Dates are plain "yyyy-MM-dd" strings in the user's local calendar, months
 * are "yyyy-MM".
 */

export type TransactionType = "expense" | "income"

export interface Transaction {
  id: string
  title: string
  amount: number
  category: string
  type: TransactionType
  /** yyyy-MM-dd */
  date: string
  created_at?: string
}

export interface BudgetLimit {
  id: string
  category: string
  /** yyyy-MM-01 */
  month_start: string
  limit_amount: number
}

/* ------------------------------------------------------------------------ */
/* Categories                                                                */

export interface CategoryMeta {
  name: string
  icon: LucideIcon
  /** Chart and chip colour; picked to stay readable in light and dark. */
  color: string
  /** Words in a description that suggest this category (quick entry). */
  keywords?: string[]
}

const hue = (h: number, l = 0.7, c = 0.14) => `oklch(${l} ${c} ${h})`

export const EXPENSE_CATEGORIES: CategoryMeta[] = [
  { name: "Food", icon: Coffee, color: hue(55), keywords: ["coffee", "lunch", "dinner", "breakfast", "snack", "restaurant", "cafe", "pizza", "burger", "tea", "swiggy", "zomato", "food"] },
  { name: "Groceries", icon: ShoppingCart, color: hue(140), keywords: ["grocery", "groceries", "vegetables", "fruit", "milk", "supermarket", "bigbasket", "blinkit", "market"] },
  { name: "Transport", icon: Bus, color: hue(235), keywords: ["uber", "ola", "taxi", "cab", "bus", "metro", "train", "fuel", "petrol", "diesel", "parking", "toll", "auto"] },
  { name: "Shopping", icon: ShoppingBag, color: hue(340), keywords: ["clothes", "shoes", "amazon", "flipkart", "shirt", "shopping", "gadget"] },
  { name: "Bills", icon: Zap, color: hue(90), keywords: ["electricity", "water", "internet", "wifi", "phone", "recharge", "gas", "bill", "insurance"] },
  { name: "Rent", icon: Home, color: hue(20), keywords: ["rent", "maintenance", "emi", "mortgage"] },
  { name: "Health", icon: HeartPulse, color: hue(12), keywords: ["doctor", "medicine", "pharmacy", "hospital", "gym", "dentist", "health"] },
  { name: "Education", icon: BookOpen, color: hue(205), keywords: ["course", "book", "books", "tuition", "school", "college", "udemy", "fees"] },
  { name: "Entertainment", icon: Clapperboard, color: hue(300), keywords: ["movie", "netflix", "spotify", "game", "games", "concert", "prime", "hotstar", "youtube"] },
  { name: "Travel", icon: Plane, color: hue(180), keywords: ["flight", "hotel", "trip", "holiday", "vacation", "airbnb", "ticket"] },
  { name: "General", icon: Tag, color: hue(260, 0.66, 0.06) },
]

export const INCOME_CATEGORIES: CategoryMeta[] = [
  { name: "Salary", icon: Landmark, color: hue(150), keywords: ["salary", "payroll", "paycheck", "wages"] },
  { name: "Freelance", icon: Briefcase, color: hue(200), keywords: ["freelance", "client", "invoice", "project"] },
  { name: "Business", icon: Wallet, color: hue(95), keywords: ["business", "sales", "shop"] },
  { name: "Investment", icon: Banknote, color: hue(170), keywords: ["dividend", "interest", "stocks", "investment", "mutual"] },
  { name: "Gift", icon: Gift, color: hue(340), keywords: ["gift", "birthday"] },
  { name: "Allowance", icon: Receipt, color: hue(60), keywords: ["allowance", "pocket"] },
  { name: "Other", icon: Tag, color: hue(260, 0.66, 0.06) },
]

const FALLBACK: CategoryMeta = { name: "Other", icon: Tag, color: hue(260, 0.66, 0.06) }

/** Look a category up; older data can hold names that are not in the lists any more. */
export function categoryMeta(name: string, type: TransactionType = "expense"): CategoryMeta {
  const list = type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  return list.find((c) => c.name === name) ?? { ...FALLBACK, name: name || "Other" }
}

export const categoriesFor = (type: TransactionType) => (type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES)
export const defaultCategory = (type: TransactionType) => (type === "income" ? "Salary" : "Food")

/* ------------------------------------------------------------------------ */
/* Months                                                                    */

export const dateKey = (d: Date) => format(d, "yyyy-MM-dd")
export const monthOf = (dateStr: string) => dateStr.slice(0, 7)
export const monthStartKey = (ym: string) => `${ym}-01`
export const shiftMonth = (ym: string, by: number) => format(addMonths(parseISO(monthStartKey(ym)), by), "yyyy-MM")
export const currentMonth = (today: Date) => format(startOfMonth(today), "yyyy-MM")
export const daysIn = (ym: string) => getDaysInMonth(parseISO(monthStartKey(ym)))
export const monthLabel = (ym: string, long = true) => format(parseISO(monthStartKey(ym)), long ? "MMMM yyyy" : "MMM yyyy")

/** The number of the day within the month that counts as "now": today, or the last day of a past month. */
export function dayOfMonthFor(ym: string, today: Date): number {
  const current = currentMonth(today)
  if (ym < current) return daysIn(ym)
  if (ym > current) return 0
  return today.getDate()
}

/* ------------------------------------------------------------------------ */
/* Summaries                                                                 */

export interface MonthSummary {
  income: number
  spent: number
  /** income - spent */
  net: number
  /** Share of income kept, 0..1, or null with no income. */
  savingsRate: number | null
  count: number
}

export function summarizeMonth(txs: Transaction[], ym: string): MonthSummary {
  let income = 0
  let spent = 0
  let count = 0
  for (const t of txs) {
    if (monthOf(t.date) !== ym) continue
    count++
    if (t.type === "income") income += Number(t.amount)
    else spent += Number(t.amount)
  }
  return { income, spent, net: income - spent, savingsRate: income > 0 ? (income - spent) / income : null, count }
}

export interface CategoryTotal {
  category: string
  total: number
  /** Share of the month's total for that type, 0..1. */
  share: number
  count: number
}

export function categoryTotals(txs: Transaction[], ym: string, type: TransactionType = "expense"): CategoryTotal[] {
  const map = new Map<string, { total: number; count: number }>()
  let sum = 0
  for (const t of txs) {
    if (t.type !== type || monthOf(t.date) !== ym) continue
    const entry = map.get(t.category) ?? { total: 0, count: 0 }
    entry.total += Number(t.amount)
    entry.count++
    map.set(t.category, entry)
    sum += Number(t.amount)
  }
  return [...map]
    .map(([category, v]) => ({ category, total: v.total, count: v.count, share: sum > 0 ? v.total / sum : 0 }))
    .sort((a, b) => b.total - a.total)
}

export interface DayTotal {
  day: number
  date: string
  spent: number
  income: number
}

export function dailyTotals(txs: Transaction[], ym: string): DayTotal[] {
  const days: DayTotal[] = Array.from({ length: daysIn(ym) }, (_, i) => ({
    day: i + 1,
    date: `${ym}-${String(i + 1).padStart(2, "0")}`,
    spent: 0,
    income: 0,
  }))
  for (const t of txs) {
    if (monthOf(t.date) !== ym) continue
    const d = Number(t.date.slice(8, 10)) - 1
    if (!days[d]) continue
    if (t.type === "income") days[d].income += Number(t.amount)
    else days[d].spent += Number(t.amount)
  }
  return days
}

export interface MonthPoint {
  ym: string
  spent: number
  income: number
}

/** The last `n` months ending at `endYm`, oldest first. */
export function monthlyTrend(txs: Transaction[], endYm: string, n = 6): MonthPoint[] {
  const points: MonthPoint[] = Array.from({ length: n }, (_, i) => ({ ym: shiftMonth(endYm, i - (n - 1)), spent: 0, income: 0 }))
  const index = new Map(points.map((p, i) => [p.ym, i]))
  for (const t of txs) {
    const i = index.get(monthOf(t.date))
    if (i === undefined) continue
    if (t.type === "income") points[i].income += Number(t.amount)
    else points[i].spent += Number(t.amount)
  }
  return points
}

/** Percent change from `previous` to `current` (null when there is nothing to compare). */
export function changePct(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return ((current - previous) / previous) * 100
}

/** What the month would total if spending carried on at today's pace. */
export function projectMonthEnd(spentSoFar: number, dayOfMonth: number, daysInTheMonth: number): number {
  if (dayOfMonth <= 0) return 0
  return (spentSoFar / dayOfMonth) * daysInTheMonth
}

/* ------------------------------------------------------------------------ */
/* Budgets                                                                   */

export type BudgetState = "ok" | "warn" | "over"

export interface BudgetLine {
  category: string
  limitId: string
  limit: number
  spent: number
  remaining: number
  /** Spent as a share of the limit, uncapped (1.2 = 20% over). */
  ratio: number
  state: BudgetState
}

/** `warn` from 80% used, `over` past 100%. */
export function budgetState(ratio: number): BudgetState {
  if (ratio > 1) return "over"
  if (ratio >= 0.8) return "warn"
  return "ok"
}

export function budgetLines(txs: Transaction[], limits: BudgetLimit[], ym: string): BudgetLine[] {
  const spentBy = new Map<string, number>()
  for (const t of txs) {
    if (t.type === "expense" && monthOf(t.date) === ym) spentBy.set(t.category, (spentBy.get(t.category) ?? 0) + Number(t.amount))
  }
  return limits
    .filter((l) => monthOf(l.month_start) === ym)
    .map((l) => {
      const spent = spentBy.get(l.category) ?? 0
      const ratio = l.limit_amount > 0 ? spent / l.limit_amount : spent > 0 ? Infinity : 0
      return { category: l.category, limitId: l.id, limit: Number(l.limit_amount), spent, remaining: Number(l.limit_amount) - spent, ratio, state: budgetState(ratio) }
    })
    .sort((a, b) => b.ratio - a.ratio)
}

/* ------------------------------------------------------------------------ */
/* Lists                                                                     */

export interface DayGroup {
  date: string
  items: Transaction[]
  spent: number
  income: number
}

/** Newest day first; inside a day, newest entry first. */
export function groupByDay(txs: Transaction[]): DayGroup[] {
  const sorted = [...txs].sort((a, b) => (a.date === b.date ? (b.created_at ?? "").localeCompare(a.created_at ?? "") : b.date.localeCompare(a.date)))
  const groups: DayGroup[] = []
  for (const t of sorted) {
    let g = groups[groups.length - 1]
    if (!g || g.date !== t.date) {
      g = { date: t.date, items: [], spent: 0, income: 0 }
      groups.push(g)
    }
    g.items.push(t)
    if (t.type === "income") g.income += Number(t.amount)
    else g.spent += Number(t.amount)
  }
  return groups
}

export function dayHeading(date: string, today: Date): string {
  if (date === dateKey(today)) return "Today"
  if (date === dateKey(subDays(today, 1))) return "Yesterday"
  const d = parseISO(date)
  return format(d, d.getFullYear() === today.getFullYear() ? "EEE, d MMM" : "EEE, d MMM yyyy")
}

/* ------------------------------------------------------------------------ */
/* Quick entry: "coffee 120", "salary 50,000", "uber 340 yesterday"          */

export interface QuickEntry {
  title: string
  amount: number | null
  category: string | null
  /** yyyy-MM-dd when the text said "today" / "yesterday" / "2 days ago". */
  date: string | null
}

/** Find the best category for some words, or null. */
export function guessCategory(text: string, type: TransactionType): string | null {
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean)
  for (const cat of categoriesFor(type)) {
    if (cat.keywords?.some((k) => words.includes(k))) return cat.name
  }
  return null
}

const AMOUNT = /(?:^|\s)(?:rs\.?|inr|₹|\$|€|£)?\s?(\d[\d,]*(?:\.\d{1,2})?)(\s?k\b)?(?=\s|$)/i

/**
 * Turn a sentence into an entry. The last number is the amount (with commas,
 * a currency sign or a trailing k allowed), "today" / "yesterday" / "N days
 * ago" set the date, and known words pick the category.
 */
export function parseQuickEntry(text: string, type: TransactionType, today: Date): QuickEntry {
  let rest = ` ${text.trim()} `
  let date: string | null = null
  const ago = rest.match(/\s(\d+)\s+days?\s+ago\s/i)
  if (ago) {
    date = dateKey(subDays(today, Number(ago[1])))
    rest = rest.replace(ago[0], " ")
  } else if (/\syesterday\s/i.test(rest)) {
    date = dateKey(subDays(today, 1))
    rest = rest.replace(/\syesterday\s/i, " ")
  } else if (/\stoday\s/i.test(rest)) {
    date = dateKey(today)
    rest = rest.replace(/\stoday\s/i, " ")
  }

  let amount: number | null = null
  // The last number in the text is the amount.
  const matches = [...rest.matchAll(new RegExp(AMOUNT.source, "gi"))]
  const last = matches[matches.length - 1]
  if (last) {
    const value = Number(last[1].replace(/,/g, ""))
    if (Number.isFinite(value) && value > 0) {
      amount = last[2] ? value * 1000 : value
      rest = rest.slice(0, last.index) + " " + rest.slice((last.index ?? 0) + last[0].length)
    }
  }
  const title = rest.replace(/\s+/g, " ").trim()
  const titled = title ? title.charAt(0).toUpperCase() + title.slice(1) : ""
  return { title: titled, amount, category: guessCategory(title, type), date }
}

/* ------------------------------------------------------------------------ */
/* Insights: short sentences about the month                                 */

export interface Insight {
  tone: "good" | "warn" | "info"
  text: string
}

export function monthInsights(args: {
  ym: string
  today: Date
  txs: Transaction[]
  budget: BudgetLine[]
  format: (n: number) => string
}): Insight[] {
  const { ym, today, txs, budget, format: money } = args
  const out: Insight[] = []
  const now = summarizeMonth(txs, ym)
  const dom = dayOfMonthFor(ym, today)
  const dim = daysIn(ym)
  const isCurrent = ym === currentMonth(today)

  if (now.count === 0) return [{ tone: "info", text: "Nothing recorded for this month yet. Add your first entry above." }]

  // 1. Budgets first: that is the thing you can still act on.
  const over = budget.filter((b) => b.state === "over")
  const warn = budget.filter((b) => b.state === "warn")
  if (over.length) {
    out.push({ tone: "warn", text: `Over budget on ${over.map((b) => b.category).join(", ")}${over.length === 1 ? ` by ${money(Math.abs(over[0].remaining))}` : ""}.` })
  } else if (warn.length) {
    out.push({ tone: "warn", text: `${warn[0].category} is at ${Math.round(warn[0].ratio * 100)}% of its budget${warn.length > 1 ? `, and ${warn.length - 1} more ${warn.length > 2 ? "are" : "is"} close` : ""}.` })
  } else if (isCurrent && budget.length > 0 && dom > 0) {
    const totalLimit = budget.reduce((sum, b) => sum + b.limit, 0)
    const budgetSpent = budget.reduce((sum, b) => sum + b.spent, 0)
    const pace = projectMonthEnd(budgetSpent, dom, dim)
    if (totalLimit > 0 && pace > totalLimit * 1.05) out.push({ tone: "warn", text: `At this pace your budgets will run out about ${money(pace - totalLimit)} early.` })
    else if (totalLimit > 0) out.push({ tone: "good", text: `On track: ${money(Math.max(0, totalLimit - budgetSpent))} of your budgets is left for the next ${dim - dom} days.` })
  }

  // 2. Against last month, like with like: a part-month is compared with the same part of last month.
  const prevYm = shiftMonth(ym, -1)
  const prevSpent = summarizeMonth(txs, prevYm).spent
  const prevToDate = isCurrent ? spentThroughDay(txs, prevYm, dom) : prevSpent
  const change = changePct(now.spent, prevToDate)
  if (change !== null && (!isCurrent || dom >= 5) && Math.abs(change) >= 8) {
    const name = format(parseISO(monthStartKey(prevYm)), "MMMM")
    const when = isCurrent ? `by this point in ${name}` : `in ${name}`
    out.push({
      tone: change < 0 ? "good" : "info",
      text:
        change >= 100
          ? `You have spent ${(1 + change / 100).toFixed(1)}× as much as ${when}.`
          : `You have spent ${Math.abs(Math.round(change))}% ${change < 0 ? "less" : "more"} than ${when}.`,
    })
  }

  // 3. Where it goes, when one thing stands out.
  const cats = categoryTotals(txs, ym)
  const top = cats[0]
  if (top && cats.length >= 3 && now.spent > 0 && top.share >= 0.4) out.push({ tone: "info", text: `${top.category} is ${Math.round(top.share * 100)}% of what you spent.` })

  // 4. What is left over.
  if (now.savingsRate !== null) {
    if (now.savingsRate >= 0.2) out.push({ tone: "good", text: `You kept ${Math.round(now.savingsRate * 100)}% of your income.` })
    else if (now.savingsRate < 0) out.push({ tone: "warn", text: `You have spent ${money(Math.abs(now.net))} more than you earned this month.` })
  }
  return out.slice(0, 4)
}

/** Expenses in a month up to and including a day of it. */
export function spentThroughDay(txs: Transaction[], ym: string, day: number): number {
  let sum = 0
  for (const t of txs) {
    if (t.type === "expense" && monthOf(t.date) === ym && Number(t.date.slice(8, 10)) <= day) sum += Number(t.amount)
  }
  return sum
}
