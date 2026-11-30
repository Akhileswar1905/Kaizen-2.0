import { useEffect, useRef } from "react"

/** "⌘K" on Apple devices, "Ctrl K" elsewhere. */
export function searchShortcutLabel(): string {
  const apple =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.userAgent)
  return apple ? "⌘K" : "Ctrl K"
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return true
  return target.isContentEditable || target.closest('[contenteditable="true"]') !== null
}

interface Options {
  enabled: boolean
  onToggleSearch: () => void
  onCapture: () => void
}

/**
 * Global keys for the Second Brain: Ctrl/Cmd+K toggles search (works while
 * typing anywhere); a bare `c` opens quick capture when you are not typing and
 * no dialog is open. Binds nothing while the suite is switched off.
 */
export function useBrainShortcuts({ enabled, onToggleSearch, onCapture }: Options) {
  const handlers = useRef({ onToggleSearch, onCapture })
  useEffect(() => {
    handlers.current = { onToggleSearch, onCapture }
  })

  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return
      const key = event.key.toLowerCase()

      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === "k") {
        // Keep the browser (URL bar) and rich-text editors from also reacting.
        event.preventDefault()
        event.stopPropagation()
        handlers.current.onToggleSearch()
        return
      }

      if (
        key === "c" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        !event.repeat &&
        !event.defaultPrevented &&
        !isTypingTarget(event.target) &&
        !isTypingTarget(document.activeElement) &&
        !document.querySelector('[role="dialog"], [role="alertdialog"]')
      ) {
        event.preventDefault()
        handlers.current.onCapture()
      }
    }
    // Capture phase, so an editor that also binds Ctrl+K never sees it first.
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [enabled])
}
