export type Tag = { name: string; color: string }
export type Repo = { name: string; url: string; isPrivate: boolean; open: number; updatedAt: string; opened: number; closed: number }
export type Issue = {
  repo: string
  number: number
  title: string
  url: string
  state: "OPEN" | "CLOSED"
  what: "opened" | "closed" | "updated"
  updatedAt: string
  closedAt: string | null
  labels?: Tag[]
  comments?: number
  comment?: { by: string; at: string; text: string } | null
}
export type State = { repos: Repo[]; updates: Issue[]; closed: Issue[] }
export type Answer = { at: string | null; error: string | null; v: string; phone?: string; state?: State }

// One issue as the panel shows it. Comments run from old to new; `before` asks for older ones.
export type Detail = {
  title: string
  url: string
  state: "OPEN" | "CLOSED"
  by: string
  createdAt: string
  closedAt: string | null
  html: string
  labels: Tag[]
  total: number
  before: string | null
  comments: { id: string; by: string; at: string; url: string; html: string }[]
}
export type Target = { repo: string; number: number }

export function ago(iso: string | null) {
  const s = Math.max(0, (Date.now() - Date.parse(iso ?? "")) / 1000)
  if (s < 60) return "now"
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}
export const short = (name: string) => name.split("/")[1] ?? name

// Ctrl-click and middle-click keep opening a new tab.
export const isPlainClick = (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
