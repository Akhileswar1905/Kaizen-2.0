import type { BrainItem, BrainItemKind } from "@/lib/brain/items"

/**
 * "Related items": a small, dependency-free TF-IDF matcher over the flat
 * Second Brain index. Title words count 3x and tags 2x, cosine similarity does
 * the ranking, and structural links (same project/folder, project <-> task,
 * title mentioned in text) add boosts. Low-signal kinds (expenses, habits,
 * to-dos) have to earn their place. An empty result is a normal outcome.
 */

export interface RelatedMatch {
  item: BrainItem
  score: number
  /** Short human explanation, e.g. "Shares: budget, trip". */
  reason: string
}

export interface RelatedOptions {
  limit?: number
  minScore?: number
}

const DEFAULT_LIMIT = 5
const DEFAULT_MIN_SCORE = 0.15
const TITLE_WEIGHT = 3
const TAG_WEIGHT = 2
const MAX_BODY_TOKENS = 400
const MAX_TEXT_CHARS = 6000
const TODO_MIN_SCORE = 0.3
/** A single shared word only counts when the items are otherwise very alike (short titles). */
const SINGLE_WORD_MIN_SCORE = 0.4

const STOPWORDS = new Set(
  (
    "a about above after again all also am an and any are as at be because been before being below between both but by " +
    "can cant could did do does doing dont down during each few for from further had has have having he her here hers " +
    "him his how i if in into is it its just like make me more most my new no nor not now of off on once only or other " +
    "our out over own same she should so some such than that the their them then there these they this those through " +
    "to too under until up use very was we were what when where which while who whom why will with would you your " +
    "get got one two via per etc todo note notes untitled"
  ).split(" ")
)

const GENERIC_TAGS = new Set([
  "general",
  "other",
  "misc",
  "none",
  "default",
  "untagged",
  "note",
  "notes",
  "todo",
  "done",
  "pending",
])

/** Stem -> a readable surface form, so reasons say "packing" not "pack". */
const surfaceForms = new Map<string, string>()

function remember(stem: string, word: string) {
  if (surfaceForms.size > 50000) surfaceForms.clear()
  const known = surfaceForms.get(stem)
  if (!known || word.length < known.length) surfaceForms.set(stem, word)
}

function stem(word: string): string {
  if (!/^[a-z]+$/.test(word)) return word
  let out = word
  if (out.length > 4 && out.endsWith("ies")) out = out.slice(0, -3) + "y"
  else if (out.length > 5 && out.endsWith("ing")) out = out.slice(0, -3)
  else if (out.length > 4 && out.endsWith("ed")) out = out.slice(0, -2)
  else if (out.length > 3 && out.endsWith("s") && !out.endsWith("ss")) out = out.slice(0, -1)
  remember(out, word)
  return out
}

/** Lower-case, strip diacritics, collapse everything that isn't a letter or digit to one space. */
function normalise(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

function tokenise(normalised: string, max = Infinity): string[] {
  const out: string[] = []
  if (!normalised) return out
  for (const raw of normalised.split(" ")) {
    if (raw.length < 3 || STOPWORDS.has(raw)) continue
    out.push(stem(raw))
    if (out.length >= max) break
  }
  return out
}

/** Plain text from the HTML a note or page stores. Hosts use it for unsaved text. */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
}

interface Doc {
  item: BrainItem
  tf: Map<string, number>
  /** Title and tag tokens. */
  head: Set<string>
  tags: Set<string>
  /** Normalised title, and normalised body padded with spaces for whole-word search. */
  title: string
  text: string
}

interface Corpus {
  docs: Doc[]
  df: Map<string, number>
  tagDf: Map<string, number>
  idf: (token: string) => number
  /** token -> postings of (doc index, length-normalised weight). */
  postings: Map<string, { i: number; w: number }[]>
}

function prepareDoc(item: BrainItem): Doc {
  const titleNorm = normalise(item.title)
  const titleTokens = tokenise(titleNorm)
  const tagList = item.tags.map(normalise).filter(Boolean)
  const tagTokens = tagList.flatMap((tag) => tokenise(tag))
  const bodyNorm = normalise(item.body.slice(0, MAX_TEXT_CHARS * 2)).slice(0, MAX_TEXT_CHARS)
  const bodyTokens = tokenise(bodyNorm, MAX_BODY_TOKENS)

  const bodyCounts = new Map<string, number>()
  for (const token of bodyTokens) bodyCounts.set(token, (bodyCounts.get(token) ?? 0) + 1)
  const tf = new Map<string, number>()
  for (const [token, count] of bodyCounts) tf.set(token, 1 + Math.log(count))
  for (const token of titleTokens) tf.set(token, (tf.get(token) ?? 0) + TITLE_WEIGHT)
  for (const token of tagTokens) tf.set(token, (tf.get(token) ?? 0) + TAG_WEIGHT)

  return {
    item,
    tf,
    head: new Set([...titleTokens, ...tagTokens]),
    tags: new Set(tagList),
    title: titleNorm,
    text: ` ${bodyNorm} `,
  }
}

const corpusCache = new WeakMap<BrainItem[], Corpus>()

function buildCorpus(items: BrainItem[]): Corpus {
  const docs = items.map(prepareDoc)
  const df = new Map<string, number>()
  const tagDf = new Map<string, number>()
  for (const doc of docs) {
    for (const token of doc.tf.keys()) df.set(token, (df.get(token) ?? 0) + 1)
    for (const tag of doc.tags) tagDf.set(tag, (tagDf.get(tag) ?? 0) + 1)
  }
  const total = docs.length
  const idf = (token: string) => Math.log((total + 1) / ((df.get(token) ?? 0) + 1)) + 1

  const postings = new Map<string, { i: number; w: number }[]>()
  docs.forEach((doc, i) => {
    let norm = 0
    const weights: [string, number][] = []
    for (const [token, tf] of doc.tf) {
      const w = tf * idf(token)
      weights.push([token, w])
      norm += w * w
    }
    norm = Math.sqrt(norm) || 1
    for (const [token, w] of weights) {
      const list = postings.get(token)
      const entry = { i, w: w / norm }
      if (list) list.push(entry)
      else postings.set(token, [entry])
    }
  })
  return { docs, df, tagDf, idf, postings }
}

function corpusFor(items: BrainItem[]): Corpus {
  let corpus = corpusCache.get(items)
  if (!corpus) {
    corpus = buildCorpus(items)
    corpusCache.set(items, corpus)
  }
  return corpus
}

const KIND_NOUN: Record<BrainItemKind, string> = {
  note: "note",
  page: "page",
  project: "project",
  task: "task",
  todo: "to-do",
  journal: "entry",
  habit: "habit",
  expense: "expense",
  learning: "item",
}

function mentionable(doc: Doc, corpus: Corpus): boolean {
  const title = doc.title
  if (title.length < 4 || title.startsWith("untitled")) return false
  const words = title.split(" ").filter((w) => w.length >= 2)
  if (words.length >= 2) return true
  // A single word only counts when it is distinctive in this collection.
  const token = tokenise(title)[0]
  if (!token) return false
  return (corpus.df.get(token) ?? 0) <= Math.max(2, corpus.docs.length * 0.02)
}

function sharedTerms(target: Doc, candidate: Doc, corpus: Corpus): string[] {
  const shared: { token: string; weight: number }[] = []
  for (const [token, a] of target.tf) {
    const b = candidate.tf.get(token)
    if (b === undefined) continue
    shared.push({ token, weight: Math.min(a, b) * corpus.idf(token) })
  }
  shared.sort((x, y) => y.weight - x.weight)
  return shared.slice(0, 3).map((s) => surfaceForms.get(s.token) ?? s.token)
}

export function findRelated(
  target: BrainItem,
  items: BrainItem[],
  opts: RelatedOptions = {}
): RelatedMatch[] {
  const limit = opts.limit ?? DEFAULT_LIMIT
  const minScore = opts.minScore ?? DEFAULT_MIN_SCORE
  if (limit <= 0 || items.length === 0) return []

  const corpus = corpusFor(items)
  const { docs } = corpus
  const total = docs.length
  const me = prepareDoc(target)

  // Cosine similarity through the inverted index.
  let norm = 0
  const weights: [string, number][] = []
  for (const [token, tf] of me.tf) {
    const w = tf * corpus.idf(token)
    weights.push([token, w])
    norm += w * w
  }
  norm = Math.sqrt(norm) || 1
  const cosine = new Float64Array(total)
  const sharedCount = new Uint16Array(total)
  for (const [token, w] of weights) {
    const list = corpus.postings.get(token)
    if (!list) continue
    // Words that appear in most items say nothing about relatedness.
    if (total >= 20 && list.length > total * 0.4) continue
    const scaled = w / norm
    for (const { i, w: cw } of list) {
      cosine[i] += scaled * cw
      sharedCount[i]++
    }
  }

  const checkMentions = mentionable(me, corpus)
  const myTitleNeedle = ` ${me.title} `
  const myTags = [...me.tags].filter(
    (tag) =>
      !GENERIC_TAGS.has(tag) && (corpus.tagDf.get(tag) ?? 0) <= Math.max(3, total * 0.1)
  )
  const noun = KIND_NOUN[target.kind]

  type Candidate = {
    doc: Doc
    score: number
    structural: string | null
    mention: string | null
    sharedTag: string | null
  }
  const candidates: Candidate[] = []

  for (let i = 0; i < total; i++) {
    const doc = docs[i]
    const item = doc.item
    if (item.id === target.id) continue

    let score = cosine[i]
    let structural: string | null = null
    let mention: string | null = null
    let sharedTag: string | null = null

    // Structural links.
    if (target.kind === "project" && item.kind === "task" && item.parentRef === target.ref) {
      score += 0.25
      structural = "Task in this project"
    } else if (target.kind === "task" && item.kind === "project" && item.ref === target.parentRef) {
      score += 0.5
      structural = "Project of this task"
    } else if (
      target.parentRef !== undefined &&
      target.parentRef !== "" &&
      item.parentRef === target.parentRef
    ) {
      score += 0.2
      structural =
        target.kind === "task" || item.kind === "task"
          ? "Same project"
          : target.kind === "note" && item.kind === "note"
            ? "Same folder"
            : "Same group"
    }

    // Explicit mentions of one another's titles.
    if (checkMentions && doc.text.includes(myTitleNeedle)) {
      score += 0.25
      mention = `Mentions this ${noun}`
    }
    if (me.text.length > 2 && mentionable(doc, corpus) && me.text.includes(` ${doc.title} `)) {
      score += 0.35
      mention = `Mentioned in this ${noun}`
    }

    // Rare shared tags help, but never carry a match on their own.
    for (const tag of myTags) {
      if (doc.tags.has(tag)) {
        score += 0.06
        sharedTag ??= tag
      }
    }

    if (score < minScore) continue

    // Low-signal kinds have to earn their place.
    if (!structural && !mention) {
      if (sharedCount[i] < 2 && score < SINGLE_WORD_MIN_SCORE) continue
      if (item.kind === "expense" || item.kind === "habit") {
        let overlap = 0
        for (const token of doc.head) if (me.head.has(token)) overlap++
        if (overlap < 2) continue
      } else if (item.kind === "todo" && score < Math.max(minScore, TODO_MIN_SCORE)) {
        continue
      }
    }
    candidates.push({ doc, score, structural, mention, sharedTag })
  }

  candidates.sort((a, b) => b.score - a.score || a.doc.item.title.localeCompare(b.doc.item.title))

  // Keep the list varied: no single kind takes over the strip.
  const perKind = Math.max(2, Math.ceil(limit * 0.6))
  const counts = new Map<BrainItemKind, number>()
  const out: RelatedMatch[] = []
  for (const candidate of candidates) {
    const kind = candidate.doc.item.kind
    const used = counts.get(kind) ?? 0
    if (used >= perKind) continue
    counts.set(kind, used + 1)

    let reason = candidate.structural ?? candidate.mention
    if (!reason) {
      const terms = sharedTerms(me, candidate.doc, corpus)
      if (terms.length > 0) reason = `Shares: ${terms.join(", ")}`
      else if (candidate.sharedTag) reason = `Same tag: ${candidate.sharedTag}`
      else reason = "Related"
    }
    out.push({ item: candidate.doc.item, score: Math.round(candidate.score * 1000) / 1000, reason })
    if (out.length >= limit) break
  }
  return out
}
