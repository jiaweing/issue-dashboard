// Counts visits in Plausible. The usual script sends whole addresses, and here they hold names of repos, people and
// issues. So this sends the kind of page or link and nothing else.
const SITE = "issues.jiaweing.com"
const SERVER = "https://data.amajor.ai/api/event"

function read(address: string, here?: string) {
  try {
    return new URL(address, here)
  } catch {
    return null
  }
}

/** "/issue" for "/owner/repo/12", "/account/closed" for "/name/closed". */
export function kindOfPage(path: string) {
  const [first = "", second = ""] = path.split("/").filter(Boolean)
  const list = /^(updates|closed|stats)$/
  if (!first || (!second && list.test(first))) return `/${first}`
  if (!second) return "/account"
  return list.test(second) && path.split("/").filter(Boolean).length === 2 ? `/account/${second}` : "/issue"
}

/** "GitHub: issue" and the like. Empty for a link that stays on this site. */
export function kindOfLink(address: string, here = location.origin) {
  const url = read(address, here)
  if (!url || !/^https?:$/.test(url.protocol) || url.origin === here) return ""
  if (url.hostname !== "github.com") return "Other site"
  const [owner, repo, part = ""] = url.pathname.split("/").filter(Boolean)
  const parts: Record<string, string> = { issues: "issue", pull: "pull request", actions: "Actions", commit: "commit" }
  if (owner === "settings" || owner === "apps" || owner === "login") return "GitHub: settings"
  return `GitHub: ${repo ? (part ? (Object.hasOwn(parts, part) ? parts[part] : "other") : "repo") : owner ? "person" : "other"}`
}

function send(name: string, props?: Record<string, string>) {
  // Not on a computer that runs the code, not in previews, not for robots.
  if (location.hostname !== SITE || navigator.webdriver) return
  try {
    if (localStorage.getItem("plausible_ignore") === "true") return
  } catch {}
  const from = read(document.referrer)
  const body = JSON.stringify({ n: name, d: SITE, u: `https://${SITE}${kindOfPage(location.pathname)}`, r: from && from.origin !== location.origin ? from.origin : null, p: props })
  fetch(SERVER, { method: "POST", headers: { "Content-Type": "text/plain" }, body, keepalive: true, credentials: "omit", referrerPolicy: "no-referrer" }).catch(() => {})
}

export const countPage = () => send("pageview")

export function countLink(address: string) {
  const kind = kindOfLink(address)
  if (kind) send("Outbound Link: Click", { url: kind })
}

/** Counts every link that leads to another site. */
export function countLinks() {
  const look = (e: MouseEvent) => {
    const link = e.button < 2 && e.target instanceof Element && e.target.closest<HTMLAnchorElement>("a[href]")
    if (link) countLink(link.href)
  }
  document.addEventListener("click", look, true)
  document.addEventListener("auxclick", look, true)
}
