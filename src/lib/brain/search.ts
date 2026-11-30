/**
 * Search ranking and highlighting for the Second Brain palette.
 * Pure: no React, no DOM, no network, so it can be unit-tested on its own.
 *
 *  - case and diacritic insensitive ("cafe" finds "Café")
 *  - every word of the query must match somewhere (AND)
 *  - title prefix > title word start > title substring > tag > body
 *  - a small boost for recently touched items; ties keep the input order
 */
import type { BrainItem } from "./items"

/** Lower-cases and strips accents. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
}

/** The distinct, folded words of a query. */
export function tokenize(query: string): string[] {
  const out: string[] = []
  for (const word of fold(query).split(/\s+/)) {
    if (word && !out.includes(word)) out.push(word)
  }
  return out
}

const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch)

/** How well `term` matches `text` (both already folded): 0 = no match. */
function fieldScore(text: string, term: string): number {
  const first = text.indexOf(term)
  if (first < 0) return 0
  if (first === 0) return text.length === term.length ? 120 : 100 // exact title, or prefix
  let at = first
  while (at >= 0) {
    if (!isWordChar(text[at - 1])) return 80 // starts a later word
    at = text.indexOf(term, at + 1)
  }
  return 60
}

/**
 * Scores free text (an action label, say) against the query words.
 * Null when any word is missing.
 */
export function scoreText(text: string, terms: string[]): number | null {
  if (!terms.length) return 0
  const folded = fold(text)
  let total = 0
  for (const term of terms) {
    const score = fieldScore(folded, term)
    if (!score) return null
    total += score
  }
  return total
}

interface Prepared {
  title: string
  body: string
  tags: string[]
}

// Folding long bodies is the expensive part, so each item is folded once.
const prepared = new WeakMap<BrainItem, Prepared>()

function prepare(item: BrainItem): Prepared {
  let p = prepared.get(item)
  if (!p) {
    p = {
      title: fold(item.title),
      body: fold(item.body),
      tags: item.tags.map(fold),
    }
    prepared.set(item, p)
  }
  return p
}

const DAY_MS = 86_400_000
const RECENCY_MAX = 8
const RECENCY_HALF_LIFE_DAYS = 45

function recencyBoost(date: string | undefined, now: number): number {
  if (!date) return 0
  const time = Date.parse(date)
  if (!Number.isFinite(time)) return 0
  const ageDays = Math.abs(now - time) / DAY_MS
  return RECENCY_MAX * Math.pow(0.5, ageDays / RECENCY_HALF_LIFE_DAYS)
}

export interface SearchHit {
  item: BrainItem
  score: number
  /** True when at least one query word was found in the body (so a snippet is worth showing). */
  bodyMatched: boolean
}

export interface SearchOptions {
  limit?: number
  /** Epoch ms used for the recency boost; defaults to now. */
  now?: number
}

function scoreItem(item: BrainItem, terms: string[], phrase: string, now: number): SearchHit | null {
  const p = prepare(item)
  let total = 0
  let bodyMatched = false
  for (const term of terms) {
    const inTitle = fieldScore(p.title, term)
    let best = inTitle
    let inTag = 0
    for (const tag of p.tags) {
      const s = tag.startsWith(term) ? 45 : tag.includes(term) ? 40 : 0
      if (s > inTag) inTag = s
    }
    if (inTag > best) best = inTag
    const inBody = p.body.includes(term)
    if (inBody) bodyMatched = true
    if (inBody && best < 20) best = 20
    if (!best) return null // AND: every word has to land somewhere
    total += best
  }
  if (terms.length > 1 && p.title.includes(phrase)) total += 15
  return { item, score: total + recencyBoost(item.date, now), bodyMatched }
}

/** Ranked matches for `query`, best first. Empty when the query has no words. */
export function searchItems(
  items: readonly BrainItem[],
  query: string,
  { limit = 30, now = Date.now() }: SearchOptions = {}
): SearchHit[] {
  const terms = tokenize(query)
  if (!terms.length) return []
  const phrase = terms.join(" ")
  const hits: { hit: SearchHit; index: number }[] = []
  items.forEach((item, index) => {
    const hit = scoreItem(item, terms, phrase, now)
    if (hit) hits.push({ hit, index })
  })
  hits.sort((a, b) => b.hit.score - a.hit.score || a.index - b.index)
  return hits.slice(0, limit).map((entry) => entry.hit)
}

/** The most recently touched items (items without a date go last, in input order). */
export function recentItems(items: readonly BrainItem[], limit = 8): BrainItem[] {
  const time = (item: BrainItem) => {
    const t = item.date ? Date.parse(item.date) : NaN
    return Number.isFinite(t) ? t : -Infinity
  }
  return items
    .map((item, index) => ({ item, index, t: time(item) }))
    .sort((a, b) => (b.t === a.t ? a.index - b.index : b.t > a.t ? 1 : -1))
    .slice(0, limit)
    .map((entry) => entry.item)
}

// ---------------------------------------------------------------------------
// Highlighting
// ---------------------------------------------------------------------------

export interface Segment {
  text: string
  match: boolean
}

interface Folded {
  folded: string
  /** Original index where each folded unit starts/ends; null when folding kept the length (the usual case). */
  starts: number[] | null
  ends: number[] | null
}

/** Folds `text` and remembers how folded positions map back to the original. */
function foldAligned(text: string): Folded {
  const quick = fold(text)
  if (quick.length === text.length) return { folded: quick, starts: null, ends: null }
  let folded = ""
  const starts: number[] = []
  const ends: number[] = []
  let at = 0
  for (const ch of text) {
    const f = fold(ch)
    for (let k = 0; k < f.length; k++) {
      starts.push(at)
      ends.push(at + ch.length)
    }
    folded += f
    at += ch.length
  }
  return { folded, starts, ends }
}

const MAX_MATCHES_PER_TERM = 50

function matchRanges(text: string, terms: string[]): { folded: Folded; ranges: [number, number][] } {
  const folded = foldAligned(text)
  const raw: [number, number][] = []
  for (const term of terms) {
    let from = 0
    for (let n = 0; n < MAX_MATCHES_PER_TERM; n++) {
      const at = folded.folded.indexOf(term, from)
      if (at < 0) break
      raw.push([at, at + term.length])
      from = at + term.length
    }
  }
  raw.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged: [number, number][] = []
  for (const range of raw) {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([range[0], range[1]])
  }
  const ranges = merged.map(([s, e]): [number, number] => {
    if (!folded.starts || !folded.ends) return [s, e]
    // A combining accent right after the last matched letter belongs to it.
    let end = folded.ends[e - 1]
    while (end < text.length && /\p{M}/u.test(text[end])) end++
    return [folded.starts[s], end]
  })
  return { folded, ranges }
}

/** Splits `text` into plain and matching pieces. Safe to render as React text nodes. */
export function highlight(text: string, terms: string[]): Segment[] {
  if (!text) return []
  if (!terms.length) return [{ text, match: false }]
  const { ranges } = matchRanges(text, terms)
  const segments: Segment[] = []
  let cursor = 0
  for (const [start, end] of ranges) {
    if (start > cursor) segments.push({ text: text.slice(cursor, start), match: false })
    segments.push({ text: text.slice(start, end), match: true })
    cursor = end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false })
  return segments
}

/**
 * A short excerpt of `body` around the first match, with matches marked.
 * With no match it is simply the start of the body.
 */
export function snippet(body: string, terms: string[], maxLength = 140): Segment[] {
  const text = body.replace(/\s+/g, " ").trim()
  if (!text) return []
  let first = 0
  if (terms.length) {
    const { ranges } = matchRanges(text, terms)
    if (ranges.length) first = ranges[0][0]
  }
  let start = Math.max(0, first - Math.floor(maxLength / 3))
  if (start > 0) {
    // Begin at a word boundary so the excerpt doesn't open mid-word.
    const space = text.indexOf(" ", start)
    if (space >= 0 && space < first) start = space + 1
  }
  let end = Math.min(text.length, start + maxLength)
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end)
    if (space > first + 1) end = space
  }
  const segments = highlight(text.slice(start, end), terms)
  if (start > 0) segments.unshift({ text: "…", match: false })
  if (end < text.length) segments.push({ text: "…", match: false })
  return segments
}
