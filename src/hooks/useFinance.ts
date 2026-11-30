import { useCallback, useEffect, useState } from "react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/contexts/AuthContext"
import { useGamification } from "@/contexts/GamificationContext"
import { monthOf, type BudgetLimit, type Transaction, type TransactionType } from "@/lib/finance"

export interface NewTransaction {
  title: string
  amount: number
  category: string
  type: TransactionType
  /** yyyy-MM-dd */
  date: string
}

type Result = { error: string | null }

const MAX_ROWS = 5000

const friendly = (message: string, code?: string) =>
  message.includes("type") || code === "42703" || code === "PGRST204"
    ? "Income tracking needs a database update. Run supabase/income_tracking.sql in your Supabase SQL Editor, then reload."
    : message

/**
 * Loads the signed-in user's money entries and monthly budgets, and changes
 * them. Everything lives in the `expenses` table (type "expense" or "income")
 * and `expense_limits` (one row per category per month).
 */
export function useFinance() {
  const { user } = useAuth()
  const { triggerGamificationEvent, subtractGamificationPoints } = useGamification()
  const userId = user?.id
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [limits, setLimits] = useState<BudgetLimit[]>([])
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) return
    let active = true
    void (async () => {
      const [tx, lim] = await Promise.all([
        supabase
          .from("expenses")
          .select("*")
          .eq("user_id", userId)
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(MAX_ROWS),
        supabase.from("expense_limits").select("*").eq("user_id", userId),
      ])
      if (!active) return
      if (tx.error) setLoadError(friendly(tx.error.message, tx.error.code))
      else {
        setLoadError(null)
        // Rows from before income tracking have no type: they were expenses.
        setTransactions(((tx.data ?? []) as Transaction[]).map((t) => ({ ...t, type: t.type === "income" ? "income" : "expense", amount: Number(t.amount) })))
      }
      if (!lim.error) setLimits(((lim.data ?? []) as BudgetLimit[]).map((l) => ({ ...l, limit_amount: Number(l.limit_amount) })))
      setLoadedFor(userId)
    })()
    return () => {
      active = false
    }
  }, [userId])

  const loading = Boolean(userId) && loadedFor !== userId

  const addTransaction = useCallback(
    async (input: NewTransaction): Promise<Result & { row?: Transaction }> => {
      if (!userId) return { error: "Sign in again to save this." }
      const { data, error } = await supabase
        .from("expenses")
        .insert({ user_id: userId, ...input })
        .select()
        .single()
      if (error || !data) return { error: friendly(error?.message ?? "Could not save this entry.", error?.code) }
      const row = { ...(data as Transaction), amount: Number(data.amount) }
      setTransactions((current) => [row, ...current])
      if (input.type === "expense") await triggerGamificationEvent({ type: "FINANCE_LOGGED", amount: 1 })
      return { error: null, row }
    },
    [userId, triggerGamificationEvent]
  )

  const updateTransaction = useCallback(
    async (id: string, patch: Partial<NewTransaction>): Promise<Result> => {
      if (!userId) return { error: "Sign in again to save this." }
      const { data, error } = await supabase.from("expenses").update(patch).eq("id", id).eq("user_id", userId).select().single()
      if (error || !data) return { error: friendly(error?.message ?? "Could not save this change.", error?.code) }
      setTransactions((current) => current.map((t) => (t.id === id ? { ...(data as Transaction), amount: Number(data.amount) } : t)))
      return { error: null }
    },
    [userId]
  )

  /** Removes an entry and hands it back, so the caller can offer Undo. */
  const removeTransaction = useCallback(
    async (id: string): Promise<Result & { removed?: Transaction }> => {
      const removed = transactions.find((t) => t.id === id)
      if (!removed || !userId) return { error: "That entry is already gone." }
      setTransactions((current) => current.filter((t) => t.id !== id))
      const { error } = await supabase.from("expenses").delete().eq("id", id).eq("user_id", userId)
      if (error) {
        setTransactions((current) => [removed, ...current])
        return { error: "Could not delete this entry: " + error.message }
      }
      if (removed.type === "expense") await subtractGamificationPoints({ type: "FINANCE_LOGGED", amount: 1 })
      return { error: null, removed }
    },
    [transactions, userId, subtractGamificationPoints]
  )

  /** Puts a deleted entry back (same id and date). */
  const restoreTransaction = useCallback(
    async (row: Transaction): Promise<Result> => {
      if (!userId) return { error: "Sign in again to restore this." }
      const { data, error } = await supabase
        .from("expenses")
        .insert({ id: row.id, user_id: userId, title: row.title, amount: row.amount, category: row.category, type: row.type, date: row.date })
        .select()
        .single()
      if (error || !data) return { error: "Could not restore it: " + (error?.message ?? "unknown error") }
      setTransactions((current) => [{ ...(data as Transaction), amount: Number(data.amount) }, ...current])
      if (row.type === "expense") await triggerGamificationEvent({ type: "FINANCE_LOGGED", amount: 1 })
      return { error: null }
    },
    [userId, triggerGamificationEvent]
  )

  /** Set a category's budget for a month (creates it or changes it). */
  const setBudget = useCallback(
    async (category: string, ym: string, amount: number): Promise<Result> => {
      if (!userId) return { error: "Sign in again to save this." }
      const monthStart = `${ym}-01`
      const existing = limits.find((l) => l.category === category && monthOf(l.month_start) === ym)
      if (existing) {
        const { data, error } = await supabase.from("expense_limits").update({ limit_amount: amount }).eq("id", existing.id).eq("user_id", userId).select().single()
        if (error || !data) return { error: error?.message ?? "Could not save this budget." }
        setLimits((current) => current.map((l) => (l.id === existing.id ? { ...(data as BudgetLimit), limit_amount: Number(data.limit_amount) } : l)))
      } else {
        const { data, error } = await supabase
          .from("expense_limits")
          .insert({ user_id: userId, category, month_start: monthStart, limit_amount: amount })
          .select()
          .single()
        if (error || !data) return { error: error?.message ?? "Could not save this budget." }
        setLimits((current) => [...current, { ...(data as BudgetLimit), limit_amount: Number(data.limit_amount) }])
      }
      return { error: null }
    },
    [userId, limits]
  )

  const removeBudget = useCallback(
    async (id: string): Promise<Result> => {
      if (!userId) return { error: "Sign in again to save this." }
      const previous = limits
      setLimits((current) => current.filter((l) => l.id !== id))
      const { error } = await supabase.from("expense_limits").delete().eq("id", id).eq("user_id", userId)
      if (error) {
        setLimits(previous)
        return { error: "Could not remove this budget: " + error.message }
      }
      return { error: null }
    },
    [userId, limits]
  )

  /** Start a month from another month's budgets (only categories not set yet). */
  const copyBudgets = useCallback(
    async (fromYm: string, toYm: string): Promise<Result & { copied: number }> => {
      if (!userId) return { error: "Sign in again to save this.", copied: 0 }
      const have = new Set(limits.filter((l) => monthOf(l.month_start) === toYm).map((l) => l.category))
      const rows = limits
        .filter((l) => monthOf(l.month_start) === fromYm && !have.has(l.category))
        .map((l) => ({ user_id: userId, category: l.category, month_start: `${toYm}-01`, limit_amount: l.limit_amount }))
      if (rows.length === 0) return { error: null, copied: 0 }
      const { data, error } = await supabase.from("expense_limits").insert(rows).select()
      if (error || !data) return { error: error?.message ?? "Could not copy the budgets.", copied: 0 }
      setLimits((current) => [...current, ...(data as BudgetLimit[]).map((l) => ({ ...l, limit_amount: Number(l.limit_amount) }))])
      return { error: null, copied: data.length }
    },
    [userId, limits]
  )

  return {
    transactions,
    limits,
    loading,
    loadError,
    addTransaction,
    updateTransaction,
    removeTransaction,
    restoreTransaction,
    setBudget,
    removeBudget,
    copyBudgets,
  }
}
