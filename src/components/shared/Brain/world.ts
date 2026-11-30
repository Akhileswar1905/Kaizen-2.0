import { useEffect, useState } from "react"

/** The glass look shared by every panel floating over the brain world. */
export const GLASS_PANEL =
  "rounded-2xl border border-border/60 bg-background/70 shadow-xl backdrop-blur-md"

/**
 * Deep space behind the transparent 3D canvas: a dark core with faint violet
 * and blue glows, or a pale lavender version of the same in light mode.
 */
export function spaceBackdrop(dark: boolean): string {
  return dark
    ? [
        "radial-gradient(55% 45% at 12% 88%, rgba(124, 58, 237, 0.16), transparent 70%)",
        "radial-gradient(45% 40% at 88% 12%, rgba(14, 165, 233, 0.1), transparent 70%)",
        "radial-gradient(ellipse 120% 90% at 50% 42%, #151c44 0%, #0a0e22 45%, #04050c 100%)",
      ].join(", ")
    : [
        "radial-gradient(55% 45% at 12% 88%, rgba(167, 139, 250, 0.2), transparent 70%)",
        "radial-gradient(45% 40% at 88% 12%, rgba(56, 189, 248, 0.14), transparent 70%)",
        "radial-gradient(ellipse 120% 90% at 50% 42%, #ffffff 0%, #eef0fb 50%, #d9def2 100%)",
      ].join(", ")
}

/** Follows the app's light/dark class so the 3D scene matches the theme. */
export function useIsDark() {
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains("dark")
  )
  useEffect(() => {
    const root = document.documentElement
    const observer = new MutationObserver(() =>
      setDark(root.classList.contains("dark"))
    )
    observer.observe(root, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
  }, [])
  return dark
}
