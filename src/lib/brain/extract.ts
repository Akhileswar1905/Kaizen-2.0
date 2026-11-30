/**
 * Turns the different shapes the app stores text in (rich-text HTML, JSON
 * documents for tables/boards/goals...) into plain searchable text.
 * Pure: no React, no network.
 */

const ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
}

/** Drops tags and decodes the handful of entities the editor produces. */
export function stripMarkup(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39|apos);/g, (m) => ENTITIES[m] ?? m)
    .replace(/\s+/g, " ")
    .trim()
}

/** Plain text, capped. Cheap enough to run for a few hundred notes. */
export function plainText(value: unknown, max = 6000): string {
  if (typeof value !== "string" || !value) return ""
  const text = value.includes("<") ? stripMarkup(value) : value.replace(/\s+/g, " ").trim()
  return text.length > max ? text.slice(0, max) : text
}

// Keys whose values are identifiers, styling or bookkeeping: never useful to search.
const SKIPPED_KEY =
  /^(id|type|kind|color|colour|icon|iconName|icon_name|box|due|date|createdAt|updatedAt|created_at|updated_at|achievedAt|columnId|share_token|sort_order)$|(Id|_id)$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/
const MAX_DEPTH = 12

/**
 * Walks any JSON value and joins its readable string leaves (HTML stripped),
 * capped at `max` characters. Defensive: unknown shapes, null, numbers and
 * very deep structures never throw.
 */
export function extractText(content: unknown, max = 4000): string {
  const parts: string[] = []
  let length = 0

  const push = (raw: string) => {
    const text = raw.includes("<") ? stripMarkup(raw) : raw.trim()
    if (!text || UUID.test(text) || ISO_DATE.test(text)) return
    parts.push(text)
    length += text.length + 1
  }

  const walk = (value: unknown, depth: number) => {
    if (length >= max || depth > MAX_DEPTH) return
    if (typeof value === "string") {
      push(value)
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (length >= max) return
        walk(item, depth + 1)
      }
    } else if (value !== null && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (length >= max) return
        if (SKIPPED_KEY.test(key)) continue
        walk(child, depth + 1)
      }
    }
  }

  walk(content, 0)
  const joined = parts.join(" ").replace(/\s+/g, " ").trim()
  return joined.length > max ? joined.slice(0, max) : joined
}
