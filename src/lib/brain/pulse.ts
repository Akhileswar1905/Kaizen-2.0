import {
  differenceInCalendarDays,
  format,
  parseISO,
  subDays,
  subMonths,
  subYears,
} from "date-fns"
import type { BrainOpenTarget } from "./items"
import type { ActiveView } from "../workspace"

/**
 * Daily Pulse rules. Pure: plain data in, a short ranked list of things worth
 * the user's attention out. No React, no network, no clock reads (the caller
 * passes `today`, including the time of day).
 *
 * All dates are local calendar days as "yyyy-MM-dd" keys, weeks start Monday.
 */

export type PulseInsight = {
  id: string
  tone: "warn" | "info" | "good"
  /** A lucide-react icon name. */
  icon: string
  text: string
  action?: { label: string; target: BrainOpenTarget | { view: ActiveView } }
}

export type PulseInput = {
  habits: {
    id: string
    title: string
    is_archived?: boolean
    /** Days per week the habit is meant to happen (1-7). */
    target_days?: number
    created_at?: string
  }[]
  /** The app's habit check-in map: `${habitId}-${yyyy-MM-dd}` -> done. */
  logs: Record<string, boolean>
  todos: { id: string; title: string; completed: boolean; date: string }[]
  projects: {
    id: string
    name: string
    status: string
    custom_page_id?: string | null
  }[]
  projectTasks: {
    id: string
    project_id: string
    status: string
    due_date: string | null
  }[]
  journals: { entry_date: string; content: string | null }[]
  notes: {
    id: string
    title: string
    content: string | null
    created_at: string
  }[]
  pages: {
    id: string
    title: string
    kind: string
    updated_at: string
    /** Any JSON-like page content; only its size matters here. */
    content?: unknown
  }[]
}

export const MAX_INSIGHTS = 5

/** A page nobody touched for this long is "stale"... */
export const STALE_AFTER_DAYS = 21
/** ...but not so long that it is obviously abandoned (that would only nag). */
export const STALE_GIVE_UP_DAYS = 180
/** Streak at risk only starts nudging in the afternoon. */
export const STREAK_NUDGE_HOUR = 16

const dayKey = (date: Date) => format(date, "yyyy-MM-dd")
const WEEKDAYS = [
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
  "Sundays",
]
/** 0 = Monday ... 6 = Sunday. */
const mondayIndex = (date: Date) => (date.getDay() + 6) % 7
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** Markup-free text, whitespace collapsed. */
export function plainText(html: string | null | undefined): string {
  return (html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
}

/** First `max` characters of a text, with an ellipsis when it was cut. */
function snippet(text: string, max = 60): string {
  const chars = Array.from(text)
  return chars.length <= max
    ? text
    : chars.slice(0, max).join("").trimEnd() + "…"
}

/** Does a custom page hold something worth coming back to (not a blank template)? */
export function hasRealContent(content: unknown): boolean {
  if (!content || typeof content !== "object") return false
  const html = (content as { html?: unknown }).html
  if (typeof html === "string" && plainText(html).length >= 80) return true
  try {
    return JSON.stringify(content).length >= 400
  } catch {
    return false
  }
}

type Candidate = { subject: string; insight: PulseInsight }

/** Done dates per habit, from the `${habitId}-${date}` check-in map. */
function doneDatesByHabit(logs: PulseInput["logs"]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  for (const [key, done] of Object.entries(logs)) {
    if (!done || key.length < 12) continue
    const habitId = key.slice(0, -11)
    const date = key.slice(-10)
    let set = map.get(habitId)
    if (!set) map.set(habitId, (set = new Set()))
    set.add(date)
  }
  return map
}

/** Consecutive done days ending today if done today, otherwise yesterday. */
function currentStreak(done: Set<string>, today: Date): number {
  let cursor = done.has(dayKey(today)) ? today : subDays(today, 1)
  let count = 0
  while (count < 800 && done.has(dayKey(cursor))) {
    count++
    cursor = subDays(cursor, 1)
  }
  return count
}

/** The longest run of consecutive days among the done dates, optionally ignoring the run that ends on `skipEnd`. */
function longestRun(done: Set<string>, skipEnd?: string): number {
  const dates = [...done].sort()
  let best = 0
  let run = 0
  let prev: Date | null = null
  let runEnd = ""
  const settle = () => {
    if (runEnd !== skipEnd) best = Math.max(best, run)
  }
  for (const key of dates) {
    const date = parseISO(key)
    if (prev && differenceInCalendarDays(date, prev) === 1) run++
    else {
      settle()
      run = 1
    }
    runEnd = key
    prev = date
  }
  settle()
  return best
}

const byTitle = <T extends { title: string; id: string }>(a: T, b: T) =>
  a.title.localeCompare(b.title) || a.id.localeCompare(b.id)

export function computePulse(input: PulseInput, today: Date): PulseInsight[] {
  const todayKey = dayKey(today)
  const habits = input.habits.filter((h) => !h.is_archived).sort(byTitle)
  const doneBy = doneDatesByHabit(input.logs)
  const found: Candidate[] = []
  const add = (subject: string, insight: PulseInsight) =>
    found.push({ subject, insight })

  // 1. Overdue project tasks: the project with the most.
  if (input.projectTasks.length > 0 && input.projects.length > 0) {
    const open = new Map(
      input.projects
        .filter((p) => p.status !== "completed")
        .map((p) => [p.id, p])
    )
    const overdue = new Map<string, { count: number; oldest: string }>()
    for (const task of input.projectTasks) {
      if (task.status === "done" || !task.due_date) continue
      if (task.due_date >= todayKey || !open.has(task.project_id)) continue
      const entry = overdue.get(task.project_id)
      if (entry) {
        entry.count++
        if (task.due_date < entry.oldest) entry.oldest = task.due_date
      } else overdue.set(task.project_id, { count: 1, oldest: task.due_date })
    }
    const worst = [...overdue.entries()]
      .map(([id, stats]) => ({ project: open.get(id)!, ...stats }))
      .sort(
        (a, b) =>
          b.count - a.count ||
          a.oldest.localeCompare(b.oldest) ||
          a.project.name.localeCompare(b.project.name) ||
          a.project.id.localeCompare(b.project.id)
      )[0]
    if (worst) {
      const pageId = worst.project.custom_page_id
      add("project:" + worst.project.id, {
        id: "overdue:" + worst.project.id,
        tone: "warn",
        icon: "TriangleAlert",
        text: `${worst.project.name} has ${plural(worst.count, "overdue task")}.`,
        action: pageId
          ? {
              label: "Open project",
              target: {
                kind: "project",
                ref: worst.project.id,
                view: `custom:${pageId}`,
              },
            }
          : undefined,
      })
    }
  }

  // 2. Streak at risk: a real streak, not done yet, and the day is getting on.
  if (habits.length > 0 && today.getHours() >= STREAK_NUDGE_HOUR) {
    let best: { habit: (typeof habits)[number]; streak: number } | null = null
    for (const habit of habits) {
      const done = doneBy.get(habit.id)
      if (!done || done.has(todayKey)) continue
      const streak = currentStreak(done, today)
      if (streak >= 5 && (!best || streak > best.streak))
        best = { habit, streak }
    }
    if (best)
      add("habit:" + best.habit.id, {
        id: "streak-risk:" + best.habit.id,
        tone: "info",
        icon: "Flame",
        text: `Keep your ${best.streak}-day ${best.habit.title} streak alive.`,
        action: { label: "Open habits", target: { view: "habits" } },
      })
  }

  // 3. Carried-over todos: unfinished since yesterday or earlier this week.
  if (input.todos.length > 0) {
    const yesterday = dayKey(subDays(today, 1))
    const weekStart = dayKey(subDays(today, mondayIndex(today)))
    const from = weekStart < yesterday ? weekStart : yesterday
    const carried = input.todos.filter(
      (todo) => !todo.completed && todo.date >= from && todo.date < todayKey
    )
    if (carried.length >= 3) {
      const onlyYesterday = carried.every((todo) => todo.date === yesterday)
      add("todos", {
        id: "carried-todos",
        tone: "warn",
        icon: "ListTodo",
        text: `${plural(carried.length, "task")} from ${
          onlyYesterday ? "yesterday" : "earlier this week"
        } ${carried.length === 1 ? "is" : "are"} still open.`,
        action: { label: "Open planner", target: { view: "planner" } },
      })
    }
  }

  // 4. A weekday a daily-ish habit keeps losing.
  if (habits.length > 0) {
    const windowStart = dayKey(subDays(today, 28))
    const picks: {
      habit: (typeof habits)[number]
      weekday: number
      misses: number
      rate: number
    }[] = []
    for (const habit of habits) {
      // Only a habit that is nearly daily has a "wrong" day to skip.
      if (habit.target_days !== undefined && habit.target_days < 6) continue
      const done = doneBy.get(habit.id)
      if (!done) continue
      const earliest = [...done].sort()[0]
      const created = habit.created_at
        ? dayKey(new Date(habit.created_at))
        : earliest
      const since = created < earliest ? created : earliest
      // Needs four whole weeks of history.
      if (!since || since > windowStart) continue
      const misses = new Array<number>(7).fill(0)
      const hits = new Array<number>(7).fill(0)
      for (let back = 1; back <= 28; back++) {
        const day = subDays(today, back)
        const index = mondayIndex(day)
        if (done.has(dayKey(day))) hits[index]++
        else misses[index]++
      }
      for (let weekday = 0; weekday < 7; weekday++) {
        if (misses[weekday] < 3) continue
        const otherDone = hits.reduce(
          (sum, n, i) => (i === weekday ? sum : sum + n),
          0
        )
        const rate = otherDone / 24
        if (rate >= 0.6)
          picks.push({ habit, weekday, misses: misses[weekday], rate })
      }
    }
    picks.sort(
      (a, b) =>
        b.misses - a.misses ||
        b.rate - a.rate ||
        byTitle(a.habit, b.habit) ||
        a.weekday - b.weekday
    )
    const pick = picks[0]
    if (pick)
      add("habit:" + pick.habit.id, {
        id: `skip:${pick.habit.id}:${pick.weekday}`,
        tone: "warn",
        icon: "CalendarX",
        text: `You often skip ${pick.habit.title} on ${WEEKDAYS[pick.weekday]}.`,
        action: { label: "Open habits", target: { view: "habits" } },
      })
  }

  // 5. A page you used to keep up that has gone quiet.
  {
    const stale = input.pages
      .filter((page) => hasRealContent(page.content))
      .map((page) => ({
        page,
        days: differenceInCalendarDays(today, new Date(page.updated_at)),
      }))
      .filter(
        ({ days }) => days >= STALE_AFTER_DAYS && days <= STALE_GIVE_UP_DAYS
      )
      .sort((a, b) => a.days - b.days || byTitle(a.page, b.page))[0]
    if (stale)
      add("page:" + stale.page.id, {
        id: "stale:" + stale.page.id,
        tone: "info",
        icon: "Hourglass",
        text: `${stale.page.title || "Untitled page"} hasn't been touched in ${
          stale.days >= 60
            ? `${Math.floor(stale.days / 30)} months`
            : `${Math.floor(stale.days / 7)} weeks`
        }.`,
        action: {
          label: "Open page",
          target: {
            kind: "page",
            ref: stale.page.id,
            view: `custom:${stale.page.id}`,
          },
        },
      })
  }

  // 6. On this day: a year ago, else a month ago, else a week ago.
  {
    const spans = [
      { label: "A year ago", date: subYears(today, 1) },
      { label: "A month ago", date: subMonths(today, 1) },
      { label: "A week ago", date: subDays(today, 7) },
    ]
    for (const { label, date } of spans) {
      const key = dayKey(date)
      const options: {
        text: string
        target: BrainOpenTarget
        subject: string
      }[] = []
      for (const entry of input.journals) {
        const text = plainText(entry.content)
        if (entry.entry_date === key && text.length >= 12)
          options.push({
            text,
            subject: "journal:" + entry.entry_date,
            target: { kind: "journal", ref: entry.entry_date, view: "journal" },
          })
      }
      for (const note of input.notes) {
        const text = plainText(note.content) || note.title
        if (dayKey(new Date(note.created_at)) === key && text.length >= 12)
          options.push({
            text,
            subject: "note:" + note.id,
            target: { kind: "note", ref: note.id, view: "notes" },
          })
      }
      // The fullest entry that day tells the most; journals win ties.
      const chosen = options.sort(
        (a, b) =>
          b.text.length - a.text.length || a.subject.localeCompare(b.subject)
      )[0]
      if (chosen) {
        add(chosen.subject, {
          id: `on-this-day:${chosen.subject}`,
          tone: "info",
          icon: "History",
          text: `${label} today you wrote: “${snippet(chosen.text)}”`,
          action: {
            label: chosen.target.kind === "journal" ? "Read entry" : "Open note",
            target: chosen.target,
          },
        })
        break
      }
    }
  }

  // 7. A win: a new longest streak, else a strong week.
  if (habits.length > 0) {
    let record: { habit: (typeof habits)[number]; streak: number } | null =
      null
    for (const habit of habits) {
      const done = doneBy.get(habit.id)
      if (!done || !done.has(todayKey)) continue
      const streak = currentStreak(done, today)
      if (streak < 7) continue
      if (streak > longestRun(done, todayKey) && (!record || streak > record.streak))
        record = { habit, streak }
    }
    if (record) {
      add("habit:" + record.habit.id, {
        id: "record:" + record.habit.id,
        tone: "good",
        icon: "Trophy",
        text: `New personal best: ${record.streak} days of ${record.habit.title}.`,
      })
    } else {
      const elapsed = mondayIndex(today) + 1
      let checkins = 0
      let expected = 0
      for (const habit of habits) {
        const done = doneBy.get(habit.id)
        expected += Math.round(
          (Math.min(7, Math.max(0, habit.target_days ?? 0)) * elapsed) / 7
        )
        if (!done) continue
        for (let back = 0; back < elapsed; back++)
          if (done.has(dayKey(subDays(today, back)))) checkins++
      }
      if (expected >= 4 && checkins >= expected * 0.8)
        add("week", {
          id: "good-week",
          tone: "good",
          icon: "Sparkles",
          text: `Great week so far: ${plural(checkins, "habit check-in")}, ${expected} expected.`,
        })
    }
  }

  // One insight per subject, best first (rules above are already in priority order).
  const seen = new Set<string>()
  const unique = found.filter(({ subject }) => {
    if (seen.has(subject)) return false
    seen.add(subject)
    return true
  })
  const priority = (c: Candidate): number => {
    const id = c.insight.id
    if (id.startsWith("overdue:")) return 0
    if (id.startsWith("streak-risk:")) return 1
    if (id === "carried-todos") return 2
    if (id.startsWith("skip:")) return 3
    if (id.startsWith("stale:")) return 4
    if (c.insight.tone === "good") return 6
    return 5 // on this day
  }
  const ranked = unique
    .map((c, order) => ({ c, order }))
    .sort((a, b) => priority(a.c) - priority(b.c) || a.order - b.order)
    .map(({ c }) => c.insight)

  if (ranked.length <= MAX_INSIGHTS) return ranked
  // Over the cap: a win is worth more than the last reminder.
  const win = ranked.find((insight) => insight.tone === "good")
  const rest = ranked.filter((insight) => insight !== win)
  const kept = new Set(
    win ? [...rest.slice(0, MAX_INSIGHTS - 1), win] : rest.slice(0, MAX_INSIGHTS)
  )
  return ranked.filter((insight) => kept.has(insight))
}
