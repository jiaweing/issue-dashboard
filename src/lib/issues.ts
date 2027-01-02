export type Tag = { name: string; color: string }
// `picture` is the one of the organization or account.
export type Repo = { name: string; url: string; picture?: string; isPrivate: boolean; open: number; updatedAt: string; opened: number; closed: number }
export type Issue = {
  repo: string
  number: number
  title: string
  url: string
  state: "OPEN" | "CLOSED"
  what: "opened" | "closed" | "updated"
  // Not there in lists that a browser kept from before.
  createdAt?: string
  updatedAt: string
  closedAt: string | null
  by?: string
  avatar?: string
  labels?: Tag[]
  // Who it is assigned to.
  people?: string[]
  comments?: number
  comment?: { by: string; avatar?: string; at: string; text: string } | null
}
// `total` is there when the lists do not hold every repo and issue. `rest` are open issues without recent activity, once they are read.
export type State = { repos: Repo[]; updates: Issue[]; closed: Issue[]; rest?: Issue[]; total?: { open: number; opened: number; closed: number }; note?: string }
// `h` is the version of the stats, see useHistory.
export type Answer = { at: string | null; error: string | null; v: string; h?: string; phone?: string; state?: State }

// One issue as the panel shows it. Comments run from old to new; `before` asks for older ones.
export type Detail = {
  title: string
  url: string
  state: "OPEN" | "CLOSED"
  by: string
  avatar?: string
  createdAt: string
  closedAt: string | null
  html: string
  labels: Tag[]
  people?: string[]
  total: number
  before: string | null
  comments: { id: string; by: string; avatar?: string; at: string; url: string; html: string }[]
}
export type Target = { repo: string; number: number }

export function ago(iso: string | null) {
  const s = Math.max(0, (Date.now() - Date.parse(iso ?? "")) / 1000)
  if (s < 60) return "now"
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}
export const ownerOf = (repo: string) => repo.split("/")[0]
export const short = (name: string) => name.split("/")[1] ?? name

export const keyOf = (i: Target) => `${i.repo}#${i.number}`
export const pathOf = (i: Target) => `/${i.repo}/${i.number}`
export const sameIssue = (a: Target | null | undefined, b: Target | null | undefined) => !!a && !!b && a.repo === b.repo && a.number === b.number

// Other clicks select, or open a new tab.
export const isPlainClick = (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
