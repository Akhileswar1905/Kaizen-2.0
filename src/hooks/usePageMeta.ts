import { useEffect } from "react"

const SITE_NAME = "Kaizen"
const DEFAULT_TITLE = "Kaizen — Personal Productivity & Learning Workspace"

/**
 * Sets the document title (and optionally a `noindex` robots hint) for the
 * current screen, restoring the defaults when the screen unmounts. Useful for
 * a single-page app where every route shares one index.html.
 */
export function usePageMeta(title?: string | null, options: { noindex?: boolean } = {}) {
  const { noindex = false } = options

  useEffect(() => {
    const previousTitle = document.title
    document.title = title ? `${title} | ${SITE_NAME}` : DEFAULT_TITLE

    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    const previousRobots = robots?.content
    if (noindex && robots) robots.content = "noindex, nofollow"

    return () => {
      document.title = previousTitle
      if (robots && previousRobots !== undefined) robots.content = previousRobots
    }
  }, [title, noindex])
}
