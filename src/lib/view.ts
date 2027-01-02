import { AlignJustifyIcon, LayoutGridIcon, ListIcon, Rows2Icon } from "lucide-react"
import { useSyncExternalStore } from "react"
import { type Issue, keyOf, ownerOf, type Repo, type State, short } from "@/lib/issues"
import { asks, countRepos, factsOf, type Hidden, needsIssues, peopleOf, type Rule, rulesIn, sift, wantsClosed, WHOLE } from "@/lib/rules"
import { byClose, labelTest } from "@/lib/stats"

export const SORTS = { open: "Most open", updatedAt: "Latest activity", opened: "Most opened today", closed: "Most closed today", name: "Name", own: "My order" }
export type RepoSort = keyof typeof SORTS
export const ISSUE_SORTS = { latest: "Latest activity", newest: "Newest", oldest: "Oldest", comments: "Most comments", repo: "Repo" }
export type IssueSort = keyof typeof ISSUE_SORTS
export const STATES = { all: "Open and closed", OPEN: "Open", CLOSED: "Closed" }
export const KINDS = { all: "All updates", opened: "Only opened", OPEN: "Only still open", closed: "Only closed" }
export const LAYOUTS = { list: "List", cards: "Cards", grid: "Grid", compact: "Compact" }
export const LAYOUT_ICONS = { list: ListIcon, cards: Rows2Icon, grid: LayoutGridIcon, compact: AlignJustifyIcon }
export const DEFAULTS = {
  q: "",
  repos: [] as string[],
  kind: "all" as keyof typeof KINDS,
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
  const { repo, sort: _, ...saved } = read("issues-view")
  const view: View = { ...DEFAULTS, ...saved }
  // Before more than one repo could be picked, the view held one name.
  if (repo && repo !== "all") view.repos = [repo]
  if (!Array.isArray(view.repos)) view.repos = []
  if (!(view.kind in KINDS)) view.kind = DEFAULTS.kind
  if (!(view.layout in LAYOUTS)) view.layout = DEFAULTS.layout
  return view
}

// The panels on a wide screen, from left to right: one of LISTS, or `repo:owner/name` for one repo.
export const LISTS = { repos: "Repos", updates: "Latest updates", closed: "Latest closes" }
export type Board = { panels: string[]; sizes: Record<string, number>; names?: Record<string, string> }
export const BOARD: Board = { panels: Object.keys(LISTS), sizes: { repos: 26, updates: 37, closed: 37 } }

export const repoOf = (panel: string) => (panel.startsWith("repo:") ? panel.slice(5) : null)
export const titleOf = (panel: string) => LISTS[panel as keyof typeof LISTS] ?? short(repoOf(panel) ?? "")

/** The name that somebody gave a panel, or its own. */
export const nameOf = (board: Board, panel: string) => board.names?.[panel] ?? titleOf(panel)
/** Its own name is no new name, so it follows the list again. */
export function withName(board: Board, panel: string, name: string): Board {
  const { [panel]: _, ...names } = board.names ?? {}
  return { ...board, names: name === titleOf(panel) ? names : { ...names, [panel]: name } }
}

export function loadBoard(): Board {
  const saved = read("issues-panels")
  const panels = Array.isArray(saved.panels) ? saved.panels.filter((p: unknown) => typeof p === "string" && (p in LISTS || repoOf(p))) : []
  const names = Object.fromEntries(Object.entries(saved.names ?? {}).filter(([, name]) => name && typeof name === "string")) as Record<string, string>
  return panels.length ? { panels: [...new Set<string>(panels)], sizes: saved.sizes ?? {}, names } : BOARD
}

// What one panel shows and in which order, on top of the filters of the board. The list of repos uses `repoSort` and `accounts`, the others the rest.
export const PLAIN = {
  repoSort: "open" as RepoSort,
  // The repos from top to bottom, for the sort "My order".
  order: [] as string[],
  sort: "latest" as IssueSort,
  state: "all" as keyof typeof STATES,
  accounts: [] as string[],
  repos: [] as string[],
  labels: [] as string[],
  people: [] as string[],
}
export type PanelView = typeof PLAIN
export type PanelViews = Record<string, PanelView>

const PANEL_VIEWS = "issues-panel-views"
export function loadPanelViews(): PanelViews {
  const saved = read(PANEL_VIEWS)
  // There was one order of the repos for the whole board before.
  const { sort } = read("issues-view")
  if (!saved.repos && sort in SORTS) saved.repos = { repoSort: sort }
  const names = (list: unknown) => (Array.isArray(list) ? list.filter((n) => typeof n === "string") : [])
  return Object.fromEntries(
    Object.entries<Partial<PanelView>>(saved).map(([panel, v]) => [
      panel,
      {
        repoSort: v?.repoSort && v.repoSort in SORTS ? v.repoSort : PLAIN.repoSort,
        order: names(v?.order),
        sort: v?.sort && v.sort in ISSUE_SORTS ? v.sort : PLAIN.sort,
        state: v?.state && v.state in STATES ? v.state : PLAIN.state,
        accounts: names(v?.accounts),
        repos: names(v?.repos),
        labels: names(v?.labels),
        people: names(v?.people),
      },
    ]),
  )
}
export const savePanelViews = (views: PanelViews) => localStorage.setItem(PANEL_VIEWS, JSON.stringify(views))

// Somebody logged out. The names they picked may be private, and the rest of how the board looks stays.
export function forgetRepos() {
  const views = Object.entries(loadPanelViews()).filter(([panel]) => !repoOf(panel))
  savePanelViews(Object.fromEntries(views.map(([panel, v]) => [panel, { ...PLAIN, repoSort: v.repoSort, sort: v.sort, state: v.state }])))
  localStorage.setItem("issues-view", JSON.stringify({ ...loadView(), q: "", repos: [] }))
  const { panels, sizes, names = {} } = loadBoard()
  const ofLists = <T,>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([p]) => !repoOf(p)))
  const lists = panels.filter((p) => !repoOf(p))
  localStorage.setItem("issues-panels", JSON.stringify(lists.length ? { panels: lists, sizes: ofLists(sizes), names: ofLists(names) } : BOARD))
  localStorage.removeItem("issues-new-repo")
  localStorage.removeItem("issues-rules")
}

// A saved repo or account that is not on this board must not hide everything.
export function knownViews(views: PanelViews, repos: Set<string>): PanelViews {
  const owners = new Set([...repos].map(ownerOf))
  return Object.fromEntries(Object.entries(views).map(([panel, v]) => [panel, { ...v, repos: v.repos.filter((n) => repos.has(n)), accounts: v.accounts.filter((n) => owners.has(n)) }]))
}
// How many filters are on. The order is not one.
export const filtersOf = (v: PanelView) => [v.state !== "all", v.accounts.length, v.repos.length, v.labels.length, v.people.length].filter(Boolean).length
// The newest issues of each repo answer "what is going on". Any other question is about all open issues.
export const looksBack = (v: PanelView) => v.sort !== "latest" || filtersOf(v) > 0
// The same for a panel with its rules. Leaving something out asks for nothing more.
export const isDeep = (panel: string, v: PanelView, rules: Rule[]) => panel !== "repos" && panel !== "closed" && (looksBack(v) || asks(rulesIn(rules, panel)))

// A filter of the whole board is on. Then the lists hold every issue that it leaves, and the numbers at the top are about those.
export const isNarrowed = (view: View, rules: Rule[]) => view.repos.length > 0 || view.kind !== DEFAULTS.kind || view.today || !!view.q.trim() || rulesIn(rules, WHOLE).length > 0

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
export const ALT = mac ? "⌥" : "Alt"

export type Lists = {
  repos: Repo[]
  issues: (panel: string) => Issue[]
  // Before the filters of the panel itself, for what it can be filtered by.
  all: (panel: string) => Issue[]
  // What the rules leave out of a panel.
  hidden: (panel: string) => Hidden<Issue | Repo>
  // The numbers of what the filters of the whole board leave. With `isClosed` they leave only closed issues, and "open" counts those.
  // `isCounted`: one by one, which takes the issues that were quiet for long too.
  total: { open: number; opened: number; closed: number; isClosed: boolean; isCounted: boolean }
}
// `peek` is the panel that shows what its rules hide.
export type Ruled = { rules: Rule[]; now: number; peek?: string }

const newest = (i: Issue) => i.createdAt ?? i.updatedAt
const orders: Record<Exclude<IssueSort, "latest">, (a: Issue, b: Issue) => number> = {
  newest: (a, b) => newest(b).localeCompare(newest(a)),
  oldest: (a, b) => newest(a).localeCompare(newest(b)),
  comments: (a, b) => (b.comments ?? 0) - (a.comments ?? 0),
  repo: (a, b) => short(a.repo).localeCompare(short(b.repo)) || a.repo.localeCompare(b.repo),
}

// What the filters of the board leave, and then those of each panel, and then the rules.
export function listsOf(data: State, view: View, views: PanelViews, { rules, now, peek }: Ruled = { rules: [], now: 0 }): Lists {
  const q = view.q.trim().toLowerCase()
  const midnight = new Date().setHours(0, 0, 0, 0)
  const has = (...parts: string[]) => !q || parts.join(" ").toLowerCase().includes(q)
  const isToday = (r: Repo) => !view.today || Date.parse(r.updatedAt) >= midnight
  const kept = new Set(data.repos.filter((r) => (!view.hasOpen || r.open) && isToday(r)).map((r) => r.name))
  const match = (i: Issue) => kept.has(i.repo) && has(i.repo, i.title, `#${i.number}`, i.by ?? "", i.comment?.text ?? "", ...(i.labels ?? []).map((l) => l.name))
  const isKind = (i: Issue) => view.kind === "all" || i.what === view.kind || i.state === view.kind
  const inRepos = (i: Issue) => !view.repos.length || view.repos.includes(i.repo)
  const updates = data.updates.filter((i) => match(i) && isKind(i))
  const [whole, own] = [rulesIn(rules, WHOLE), rulesIn(rules, "repos")]
  const isClosed = view.kind === "closed" || wantsClosed(whole)
  // Also what is not among the latest updates of its repo.
  const everything = [...new Map([...[...(data.rest ?? []), ...data.closed].filter(match), ...updates].filter(isKind).map((i) => [keyOf(i), i])).values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const closed = isClosed ? everything.filter((i) => i.state === "CLOSED").sort(byClose) : data.closed.filter(match)
  const viewOf = (panel: string) => views[panel] ?? PLAIN

  // A panel of one repo does not follow the repos that are picked.
  const all = (panel: string) => {
    if (panel === "closed") return closed.filter(inRepos)
    const repo = repoOf(panel)
    const from = looksBack(viewOf(panel)) || asks(rulesIn(rules, panel)) || isNarrowed(repo ? { ...view, repos: [] } : view, rules) ? everything : updates
    return from.filter(repo ? (i) => i.repo === repo : inRepos)
  }
  const done = new Map<string, { shown: Issue[]; hidden: Hidden<Issue> }>()
  const split = (panel: string) => {
    const before = done.get(panel)
    if (before) return before
    const { sort, state, repos, labels, people } = viewOf(panel)
    const hasLabels = labelTest(labels)
    const found = all(panel).filter(
      (i) =>
        (state === "all" || panel === "closed" || i.state === state) &&
        (!repos.length || !!repoOf(panel) || repos.includes(i.repo)) &&
        (!labels.length || hasLabels((i.labels ?? []).map((l) => l.name))) &&
        (!people.length || peopleOf(i).some((n) => people.includes(n))),
    )
    // Equal ones keep the order of their last activity.
    if (sort !== "latest") found.sort(orders[sort])
    const parts = sift(found, rulesIn(rules, panel), now, factsOf)
    done.set(panel, parts)
    return parts
  }
  const issues = (panel: string) => (panel === peek && split(panel).hidden.list.length ? split(panel).hidden.list : split(panel).shown)

  // A search also keeps the repos that hold a matching issue.
  const holds = new Set(q ? [...everything, ...closed].map((i) => i.repo) : [])
  const { repoSort: sort, accounts, order } = viewOf("repos")
  const mine = new Map(order.map((name, i) => [name, i]))
  // A repo that came later goes to the end.
  const placeOf = (r: Repo) => mine.get(r.name) ?? mine.size
  const inOrder = (list: Repo[]) =>
    list
      .filter((r) => kept.has(r.name) && (has(r.name) || holds.has(r.name)) && (!accounts.length || accounts.includes(ownerOf(r.name))))
      .sort(
        (a, b) =>
          (sort === "name" ? 0 : sort === "updatedAt" ? b.updatedAt.localeCompare(a.updatedAt) : sort === "own" ? placeOf(a) - placeOf(b) || b.open - a.open : b[sort] - a[sort]) ||
          short(a.name).localeCompare(short(b.name)),
      )
  // For a repo its own numbers are as good as counting, and better where the lists do not hold every issue.
  const found = q || view.kind === "opened" || isClosed || (view.kind === "OPEN" && data.rest) ? everything : null
  const board = countRepos(data, whole, now, found, isClosed)
  const { repos: left, out, emptied } = own.length === whole.length ? board : countRepos(data, own, now, found, isClosed)
  const picked = board.repos.filter((r) => isToday(r) && (!view.repos.length || view.repos.includes(r.name)))
  const sum = (key: "open" | "opened" | "closed") => (view.today || view.repos.length ? picked.reduce((n, r) => n + r[key], 0) : board.total[key])
  // A repo without an open issue left is hidden like any other without one.
  const isEmptied = (r: Repo) => view.hasOpen && emptied.has(r.name)
  const gone = inOrder(data.repos.filter((r) => out.has(r.name) || isEmptied(r)))
  const why = new Set(gone.flatMap((r) => out.get(r.name) ?? [...emptied.get(r.name)!]))
  const hiddenRepos: Hidden<Repo> = { list: gone, rules: Math.max(why.size, Math.min(1, gone.length)) }
  return {
    repos: peek === "repos" && gone.length ? gone : inOrder(left.filter((r) => !isEmptied(r))),
    issues,
    all,
    hidden: (panel) => (panel === "repos" ? hiddenRepos : split(panel).hidden),
    total: { open: sum("open"), opened: sum("opened"), closed: sum("closed"), isClosed, isCounted: !!found || needsIssues(whole) },
  }
}
