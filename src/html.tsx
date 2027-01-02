import DOMPurify from "dompurify"
import { memo, useMemo } from "react"
import { isPlainClick, type Target } from "@/lib/issues"
import { openPicture, usePictures } from "@/pictures"

const ISSUE_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)(?:#.*)?$/

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName !== "A") return
  node.setAttribute("target", "_blank")
  node.setAttribute("rel", "noopener noreferrer")
})
const clean = (html: string) =>
  DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ["style", "form", "button"], FORBID_ATTR: ["style", "id", "name"] })

/** A text that GitHub turned into HTML. */
export const Html = memo(function Html({ html, repos, onOpen }: { html: string; repos: Set<string>; onOpen: (t: Target) => void }) {
  const safe = useMemo(() => ({ __html: clean(html) }), [html])
  const viewer = usePictures()
  return (
    <div
      className="prose-issue"
      onClick={(e) => {
        const at = e.target as Element
        if (isPlainClick(e) && openPicture(at, at.closest("[data-pictures]") ?? e.currentTarget, viewer)) return e.preventDefault()
        const link = at.closest("a")
        const found = link && isPlainClick(e) && ISSUE_URL.exec(link.href)
        if (!found || !repos.has(found[1])) return
        e.preventDefault()
        onOpen({ repo: found[1], number: Number(found[2]) })
      }}
      dangerouslySetInnerHTML={safe}
    />
  )
})
