import { AlignJustifyIcon, LayoutGridIcon, ListIcon, Rows2Icon } from "lucide-react"
import { useSyncExternalStore } from "react"
import { type Issue, type Repo, type State, short } from "@/lib/issues"

export const SORTS = { open: "Most open", updatedAt: "Latest activity", opened: "Most opened today", closed: "Most closed today", name: "Name" }
export const KINDS = { all: "All updates", opened: "Only opened", OPEN: "Only still open", closed: "Only closed" }
export const LAYOUTS = { list: "List", cards: "Cards", grid: "Grid", compact: "Compact" }
export const LAYOUT_ICONS = { list: ListIcon, cards: Rows2Icon, grid: LayoutGridIcon, compact: AlignJustifyIcon }
export const DEFAULTS = {
  q: "",
  repos: [] as string[],
  kind: "all" as keyof typeof KINDS,
  sort: "open" as keyof typeof SORTS,
  hasOpen: true,
  today: false,
  layout: "list" as keyof typeof LAYOUTS,
  comments: true,
}
export type View = typeof DEFAULTS

function read(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? {}
  } catch {
    return {}
  }
}

export function loadView(): View {
  const { repo, ...saved } = read("issues-view")
  const view: View = { ...DEFAULTS, ...saved }
  // Before more than one repo could be picked, the view held one name.
  if (repo && repo !== "all") view.repos = [repo]
  if (!Array.isArray(view.repos)) view.repos = []
  if (!(view.kind in KINDS)) view.kind = DEFAULTS.kind
  if (!(view.sort in SORTS)) view.sort = DEFAULTS.sort
  if (!(view.layout in LAYOUTS)) view.layout = DEFAULTS.layout
  return view
}

// The panels on a wide screen, from left to right: one of LISTS, or `repo:owner/name` for one repo.
export const LISTS = { repos: "Repos", updates: "Latest updates", closed: "Latest closes" }
export type Board = { panels: string[]; sizes: Record<string, number> }
export const BOARD: Board = { panels: Object.keys(LISTS), sizes: { repos: 26, updates: 37, closed: 37 } }

export const repoOf = (panel: string) => (panel.startsWith("repo:") ? panel.slice(5) : null)
export const titleOf = (panel: string) => LISTS[panel as keyof typeof LISTS] ?? short(repoOf(panel) ?? "")

export function loadBoard(): Board {
  const saved = read("issues-panels")
  const panels = Array.isArray(saved.panels) ? saved.panels.filter((p: unknown) => typeof p === "string" && (p in LISTS || repoOf(p))) : []
  return panels.length ? { panels: [...new Set<string>(panels)], sizes: saved.sizes ?? {} } : BOARD
}

// Shares that add up to 100. A new panel gets the average of the others.
export function sharesOf({ panels, sizes }: Board) {
  const known = panels.map((p) => sizes[p]).filter((n) => n > 0)
  const average = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1
  const parts = panels.map((p) => (sizes[p] > 0 ? sizes[p] : average))
  const sum = parts.reduce((a, b) => a + b, 0)
  return Object.fromEntries(panels.map((p, i) => [p, (parts[i] / sum) * 100]))
}

export function useMedia(query: string) {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(query)
      media.addEventListener("change", changed)
      return () => media.removeEventListener("change", changed)
    },
    () => matchMedia(query).matches,
  )
}
export const usePhone = () => useMedia("(max-width: 767px)")
export const useWide = () => useMedia("(min-width: 1024px)")

const mac = /Mac|iPhone|iPad/.test(navigator.platform)
export const MOD = mac ? "⌘" : "Ctrl"

export type Lists = { repos: Repo[]; updates: Issue[]; closed: Issue[]; all: Issue[] }

// What the filters leave. `all` is not limited to the picked repos, for panels that show one repo.
export function listsOf(data: State, view: View): Lists {
  const q = view.q.trim().toLowerCase()
  const midnight = new Date().setHours(0, 0, 0, 0)
  const has = (...parts: string[]) => !q || parts.join(" ").toLowerCase().includes(q)
  const kept = new Set(
    data.repos
      .filter((r) => (!view.hasOpen || r.open) && (!view.today || Date.parse(r.updatedAt) >= midnight))
      .map((r) => r.name),
  )
  const match = (i: Issue) => kept.has(i.repo) && has(i.repo, i.title, `#${i.number}`, i.by ?? "", i.comment?.text ?? "", ...(i.labels ?? []).map((l) => l.name))
  const inRepos = (i: Issue) => !view.repos.length || view.repos.includes(i.repo)
  const all = data.updates.filter((i) => match(i) && (view.kind === "all" || i.what === view.kind || i.state === view.kind))
  const closed = data.closed.filter(match)
  // A search also keeps the repos that hold a matching issue.
  const holds = new Set(q ? [...all, ...closed].map((i) => i.repo) : [])
  const { sort } = view
  const repos = data.repos
    .filter((r) => kept.has(r.name) && (has(r.name) || holds.has(r.name)))
    .sort(
      (a, b) =>
        (sort === "name" ? 0 : sort === "updatedAt" ? b.updatedAt.localeCompare(a.updatedAt) : b[sort] - a[sort]) ||
        short(a.name).localeCompare(short(b.name)),
    )
  return { repos, updates: all.filter(inRepos), closed: closed.filter(inRepos), all }
}

export function issuesOf(panel: string, lists: Lists) {
  const repo = repoOf(panel)
  return repo ? lists.all.filter((i) => i.repo === repo) : panel === "closed" ? lists.closed : lists.updates
}
