import { addDays, format, startOfWeek } from "date-fns"

/** A summary of someone's week, written to their own membership row. */
export type CircleStats = {
  /** Habit check-ins this week (Monday to Sunday). */
  checks: number
  /** Check-ins the week is aiming for. */
  target: number
  /** Week completion, 0 to 100. */
  pct: number
  /** Longest streak across active habits. */
  streak: number
  /** Player level, when known. */
  level: number
}

export type Circle = {
  id: string
  owner_id: string
  name: string
  invite_code: string
  /** The owner switched the whole circle off. */
  frozen: boolean
  created_at: string
}

export type CircleMember = {
  circle_id: string
  user_id: string
  display_name: string
  role: "owner" | "member"
  /** This member switched the circle off for themselves. */
  paused: boolean
  share_progress: boolean
  stats: Partial<CircleStats>
  stats_updated_at: string | null
  joined_at: string
}

export const MAX_CIRCLE_MEMBERS = 12

export const EMPTY_STATS: CircleStats = {
  checks: 0,
  target: 0,
  pct: 0,
  streak: 0,
  level: 1,
}

/** Builds this week's summary from the habit data already on screen. */
export function computeShareStats(input: {
  habits: { id: string; target_days: number; is_archived: boolean }[]
  logs: Record<string, boolean>
  streak: number
  level?: number
  today?: Date
}): CircleStats {
  const weekStart = startOfWeek(input.today ?? new Date(), { weekStartsOn: 1 })
  const days = Array.from({ length: 7 }, (_, i) =>
    format(addDays(weekStart, i), "yyyy-MM-dd")
  )
  const active = input.habits.filter((habit) => !habit.is_archived)
  const checks = active.reduce(
    (total, habit) =>
      total + days.filter((day) => input.logs[`${habit.id}-${day}`]).length,
    0
  )
  const target = active.reduce((total, habit) => total + habit.target_days, 0)
  return {
    checks,
    target,
    pct: target === 0 ? 0 : Math.min(100, Math.round((checks / target) * 100)),
    streak: input.streak,
    level: input.level ?? 1,
  }
}

export type CircleState = "active" | "paused" | "frozen"

/** Frozen by the owner wins over paused by me. */
export function circleState(
  circle: Circle,
  me: CircleMember | undefined
): CircleState {
  if (circle.frozen) return "frozen"
  if (me?.paused) return "paused"
  return "active"
}

/** Who is ahead this week. Members who keep their progress private go last. */
export function rankMembers(members: CircleMember[]): CircleMember[] {
  const score = (member: CircleMember) =>
    member.paused || !member.share_progress
      ? -1
      : (member.stats.pct ?? 0) * 1000 + (member.stats.streak ?? 0)
  return [...members].sort(
    (a, b) =>
      score(b) - score(a) || a.display_name.localeCompare(b.display_name)
  )
}

export const CIRCLES_SQL_HINT =
  "Run database/circles.sql in the Supabase SQL Editor to turn on circles."

/** True when the error means the circles tables or functions don't exist yet. */
export const isMissingCirclesSchema = (message: string) =>
  /relation .*circle|does not exist|could not find the (table|function)|schema cache/i.test(
    message
  )
