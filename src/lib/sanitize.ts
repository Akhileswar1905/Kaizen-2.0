import DOMPurify from "dompurify"

// Links in user content open safely in a new tab.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A" && node.getAttribute("href")) {
    node.setAttribute("target", "_blank")
    node.setAttribute("rel", "noopener noreferrer")
  }
})

/**
 * Strips scripts, event handlers, `javascript:` URLs and other active content
 * from user-authored HTML (notes). Must be applied before the HTML is rendered
 * with `dangerouslySetInnerHTML`, especially on public share links, where the
 * content is written by someone other than the viewer.
 */
export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, { ADD_ATTR: ["target"] })
}
