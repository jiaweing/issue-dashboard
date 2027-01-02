import { ChartColumnIcon, CircleCheckIcon, Columns3Icon, CopyIcon, EyeOffIcon, LinkIcon, ListFilterIcon, LoaderCircleIcon, PlusIcon, SearchIcon, SlidersHorizontalIcon, TagIcon, UserPlusIcon, XIcon } from "lucide-react"
import { lazy, type PointerEvent, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from "react"
import { Skeleton, SkeletonBox } from "skullet/react"
import { Change, IssueItem, IssueMenu, keysIn, LIST_LOOK, linesOf, linksOf, Picker, RepoMenu, RepoRow, Rows, toggled, usePicks, visit } from "@/board"
import { ChangeWindow, lastRepo } from "@/change"
import { CommandMenu } from "@/command-menu"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { startEditing } from "@/editable"
import { BoardName, IssuePanel } from "@/issue-panel"
import { KeyWindow } from "@/key-window"
import { askLogin, connect, openWindow, pruneEdits, renameLabel, reopenIssues, say, useActions, withEdits } from "@/lib/actions"
import { focusedCard, focusKey, focusPanel, stepCard, stepPanel, useCardFocus } from "@/lib/card-focus"
import { countPage } from "@/lib/count"
import { readToken } from "@/lib/github"
import { useInstall } from "@/lib/install"
import { START, useLogin } from "@/lib/login"
import { type Issue, keyOf, ownerOf, pathOf, type Repo, sameIssue, short, type State, type Target } from "@/lib/issues"
import { keyHint, type KeyId, KEYS } from "@/lib/keys"
import { isCovered, isOutside, startMarquee } from "@/lib/marquee"
import { usePager } from "@/lib/pager"
import { fillOrder } from "@/lib/panel-drag"
import { freshKey, HISTORY_MS, useHistory, useIssues } from "@/lib/source"
import { changeRules, rulesOf, useRules, useRuleSync } from "@/lib/rule-store"
import { countRepos, factOfLabel, isBeyondStats, labelsLeftOut, leftOut, needsIssues, readHash, renameIn, type Rule, rulesIn, siftRows, toggleOut, WHOLE } from "@/lib/rules"
import { CHOICES, type Choices, FILTERS, labelsIn, loadChoices, totalsOf, withRest } from "@/lib/stats"
import { listenToKeys } from "@/lib/shortcuts"
import { usePull } from "@/lib/touch"
import { cn } from "@/lib/utils"
import { BOARD, type Board, DEFAULTS, isDeep, isNarrowed, KINDS, knownViews, LAYOUT_ICONS, LAYOUTS, LISTS, type Lists, listsOf, loadBoard, loadPanelViews, loadView, nameOf, type PanelView, PLAIN, repoOf, savePanelViews, useMedia, usePhone, useWide, type View } from "@/lib/view"
import { OwnOrder } from "@/own-order"
import { PanelFilter, UNFILTERED } from "@/panel-filter"
import { isIn, PanelFind } from "@/panel-find"
import { Panels, toTop } from "@/panels"
import { AccountMenu, BoardForm, More, Pick, Pop, SettingsMenu } from "@/parts"
import { isPeekShut, Peek, peekAt } from "@/peek"
import { Pictures } from "@/pictures"
import { HiddenCount, RuleChips } from "@/rule-bar"
import { choicesOfIssues, choicesOfRepos, RuleMenu } from "@/rule-menu"
import { draftOf, type Opening, RuleWindow } from "@/rule-window"
import { ChartsOrTables, Labels, LabelsButton, Periods, StatsOptions } from "@/stats-filters"
import { OpenCounts, Owners, Tips } from "@/tip"
import { NoteText } from "@/writing"

const readStats = () => import("@/stats")
const StatsPage = lazy(readStats)

const SHOWN = 80
const WAITING = "Your repos are still loading"
const PAGES = { repos: "", updates: "/updates", closed: "/closed", stats: "/stats" }
type Page = keyof typeof PAGES
const ALL = Object.keys(PAGES) as Page[]
// The numbers of every issue come from the site's own feed.
const WITHOUT_STATS = ALL.filter((p) => p !== "stats")
// `from` is the panel behind the open issue. Its rows are the previous and the next issue.
type Route = { board: string; page: Page; target: Target | null; from: string }

const startBoard = () => localStorage.getItem(START) ?? import.meta.env.VITE_ACCOUNTS ?? ""
const listOf = (page: Page) => (page === "closed" || page === "stats" ? page : "updates")
const pathFor = (board: string, page: Page) => (board ? `/${board}` : "") + PAGES[page] || "/"
// Some hosts write a + as %2B.
const addressNow = () => location.pathname.replace(/%2B/gi, "+")

// An open issue has its own address. The history entry remembers the list behind it and how far back that is.
function routeNow(): Route {
  // "/vercel/closed" is a list of an account, "/closed" one of this site.
  const list = /^\/(?:(?!(?:updates|closed|stats)\/?$)([\w+-]+)\/?)?(updates|closed|stats)?\/?$/.exec(addressNow())
  const found = /^\/([\w.-]+\/[\w.-]+)\/(\d+)$/.exec(location.pathname)
  const page: Page = list ? ((list[2] as Page) ?? "repos") : (history.state?.page ?? (found ? "updates" : "repos"))
  return {
    board: list ? (list[1] ?? "") : (history.state?.board ?? startBoard()),
    page,
    target: found && { repo: found[1], number: Number(found[2]) },
    from: history.state?.from ?? listOf(page),
  }
}
function firstRoute(): Route {
  const route = routeNow()
  const own = startBoard()
  if (addressNow() !== location.pathname) history.replaceState(history.state, "", addressNow())
  if (!route.board && own && !route.target && route.page !== "stats") {
    history.replaceState(null, "", pathFor(own, route.page))
    return { ...route, board: own }
  }
  // A shared issue link gets the list behind it, so Back and Close lead there.
  if (route.target && !history.state?.depth) {
    const address = location.pathname + location.hash
    history.replaceState(null, "", pathFor(route.board, "updates"))
    history.pushState({ board: route.board, page: "updates", from: "updates", depth: 1 }, "", address)
  }
  return route
}

const urlOf = ({ repo, number }: Target) => `https://github.com/${repo}/issues/${number}`

const someday = new Date().toISOString()
const sampleIssue = (i: number): Issue => ({ repo: `owner/repository-${i}`, number: 1000 + i, title: "A short line that says what the issue is about", url: `#${i}`, state: "OPEN", what: "opened", updatedAt: someday, closedAt: someday, comments: 2 })
const sample: State = {
  repos: Array.from({ length: 12 }, (_, i) => ({ name: `owner/repository-${i}`, url: `#r${i}`, isPrivate: false, open: 120, updatedAt: "", opened: 4, closed: 9 })),
  updates: Array.from({ length: 12 }, (_, i) => sampleIssue(i)),
  closed: Array.from({ length: 12 }, (_, i) => sampleIssue(i)),
}

// A rule that came with the link. It leaves the address at once, and it only opens in the window.
function takeShared(): Opening | null {
  const shared = readHash(location.hash)
  if (!shared) return null
  history.replaceState(history.state, "", location.pathname + location.search)
  return { place: WHOLE, rule: draftOf(WHOLE, shared), isShared: true }
}
const sharedAtStart = takeShared()

// What floats over the list on phones and tablets.
const FLOAT = "pointer-events-auto bg-popover/90 shadow-lg ring-1 ring-foreground/5 backdrop-blur-md"
const CHIP = cn(FLOAT, "h-11 max-w-full min-w-0 rounded-full font-normal hover:bg-popover")

// What is in front of the page and takes the keys. The open issue is a part of the page.
const isBehind = () => !!document.querySelector(["[role=dialog]:not([data-issue])", "[role=alertdialog]", "[role=menu]", "[data-slot=select-content]"].map((w) => `${w}:not([data-state=closed])`).join(", ") + ", [data-viewer], [data-dragging]")

export default function App() {
  const [{ board, page: wanted, target, from }, setRoute] = useState(firstRoute)
  const { can, me } = useLogin()
  const { state: read, isMine, fresh, clearFresh, status, error, h, hasFeed, refresh } = useIssues(board, me?.tag ?? "")
  const { repos: writable, guest, waiting, edits, note } = useActions()
  const hasStats = !board && hasFeed
  const pages = hasStats ? ALL : WITHOUT_STATS
  const page = pages.includes(wanted) ? wanted : "repos"
  const onStats = page === "stats"
  const [view, setView] = useState(loadView)
  const [layout, setLayout] = useState<Board>(loadBoard)
  const [saved, setSaved] = useState(loadPanelViews)
  const [shown, setShown] = useState(SHOWN)
  const [picked, setPicked] = useState<string[]>([])
  const [commands, setCommands] = useState(false)
  const [settings, setSettings] = useState({ open: false, accounts: false })
  const [choices, setChoices] = useState(loadChoices)
  // The rows of the stats around the open issue, as they were when it was opened.
  const [listed, setListed] = useState<Issue[]>([])
  const rules = useRules(board)
  useRuleSync(board, me?.tag ?? "")
  // The panel that shows what its rules hide.
  const [peeked, setPeeked] = useState("")
  const [opening, setOpening] = useState(sharedAtStart)
  const [filtering, setFiltering] = useState(false)
  // What a panel is narrowed to with a key. Empty while the field is open without a text.
  const [finds, setFinds] = useState<Record<string, string>>({})
  const [helping, setHelping] = useState(false)
  const [replyTo, setReplyTo] = useState("")
  const mine = useRef<Issue | null>(null)
  // The panel that a key goes to, once it is there.
  const aim = useRef({ panel: "", until: 0 })
  const closing = useRef(false)
  const isPhone = usePhone()
  const wide = useWide()
  const roomy = useMedia("(min-width: 1280px)")
  const install = useInstall()

  const known = useMemo(() => new Set((read?.repos ?? []).map((r) => r.name)), [read])
  // A saved repo that is not on this board must not hide everything.
  const repos = useMemo(() => view.repos.filter((n) => known.has(n)), [view.repos, known])
  const pager = usePager(pages, page, go, isPhone)
  const statsOn = onStats || pager.panes.some((p) => p.page === "stats")
  // A panel that is sorted or filtered by itself also looks at the issues that were quiet for long, and so do the numbers that a filter leaves.
  const narrowed = onStats ? repos.length > 0 || !!view.q.trim() || choices.labels.length > 0 || rulesIn(rules, WHOLE).length > 0 : isNarrowed({ ...view, repos }, rules)
  const deep = !onStats && (narrowed || needsIssues(rulesIn(rules, "repos")) || (wide ? layout.panels : pager.panes.map((p) => p.page)).some((p) => isDeep(p, saved[p] ?? PLAIN, rules)))
  const past = useHistory(h, hasStats && (statsOn || deep), statsOn || narrowed ? HISTORY_MS.stats : HISTORY_MS.lists)
  const rest = deep && hasStats ? past.rows : null
  const state = useMemo(() => read && withEdits(withRest(read, rest, narrowed), edits), [read, rest, narrowed, edits])

  const set = (change: Partial<View>) => setView((v) => ({ ...v, ...change }))
  const choose = (change: Partial<Choices>) => setChoices((c) => ({ ...c, ...change }))

  useEffect(() => localStorage.setItem("issues-view", JSON.stringify(view)), [view])
  useEffect(() => localStorage.setItem("issues-panels", JSON.stringify(layout)), [layout])
  useEffect(() => savePanelViews(saved), [saved])
  useEffect(() => localStorage.setItem("issues-stats", JSON.stringify(choices)), [choices])
  // The charts are the largest part of the site. They load once the rest stands.
  useEffect(() => {
    if (!hasStats) return
    const timer = setTimeout(() => readStats().catch(() => {}), 2_000)
    return () => clearTimeout(timer)
  }, [hasStats])
  useEffect(() => {
    const back = () => {
      closing.current = false
      setRoute(routeNow())
    }
    addEventListener("popstate", back)
    return () => removeEventListener("popstate", back)
  }, [])
  useEffect(() => {
    const onHash = () => setOpening((now) => takeShared() ?? now)
    addEventListener("hashchange", onHash)
    return () => removeEventListener("hashchange", onHash)
  }, [])
  useEffect(countPage, [board, page, target?.repo, target?.number])
  // Only somebody's own login or token changes something, on every board.
  const way = me ? "login" : isMine ? "pc" : readToken() ? "token" : can ? "guest" : ""
  const who = way === "login" ? me!.tag : way === "token" ? readToken() : ""
  useEffect(() => connect(way), [way, who])
  // Picks belong to the lists they were made in.
  useEffect(() => {
    setPicked([])
    setPeeked("")
    setFinds({})
  }, [board, page, wide])

  function go(next: Page) {
    history.pushState(null, "", pathFor(board, next))
    setRoute({ board, page: next, target: null, from: listOf(next) })
  }
  function openBoard(next: string) {
    if (next) localStorage.setItem(START, next)
    else localStorage.removeItem(START)
    if (next === board) return void refresh()
    const to = onStats ? "repos" : page
    history.pushState(null, "", pathFor(next, to))
    setRoute({ board: next, page: to, target: null, from: listOf(to) })
    setShown(SHOWN)
  }
  function openIssue(to: Target, list = from, step = false) {
    const depth = history.state?.depth ?? 0
    history[step ? "replaceState" : "pushState"]({ board, page, from: list, depth: step ? depth : depth + 1 }, "", pathOf(to))
    setRoute({ board, page, target: { repo: to.repo, number: to.number }, from: list })
  }
  function closeIssue() {
    if (closing.current) return
    closing.current = true
    history.go(-(history.state?.depth ?? 1))
  }
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => say("Copied"),
      () => say("This browser does not allow copying", { bad: true }),
    )

  const names = useMemo(() => (state?.repos ?? []).map((r) => r.name).sort((a, b) => short(a).localeCompare(short(b))), [state])
  const owners = useMemo(() => new Map((state?.repos ?? []).flatMap((r) => (r.picture ? [[ownerOf(r.name), r.picture] as const] : []))), [state])
  const counts = useMemo(() => new Map((state?.repos ?? []).map((r) => [r.name, r.open])), [state])
  const views = useMemo(() => knownViews(saved, known), [saved, known])
  // Rules with an age look at the clock every five minutes.
  const clock = rules.length ? Math.floor(Date.now() / 300_000) * 300_000 : 0
  const lists = useMemo(() => state && listsOf(state, { ...view, repos }, views, { rules, now: clock, peek: peeked }), [state, view, repos, views, rules, clock, peeked])
  const statRows = useMemo(() => past.rows && siftRows(past.rows, rulesIn(rules, WHOLE), clock), [past.rows, rules, clock])
  function editRules(change: (rules: Rule[]) => Rule[], text?: string) {
    const before = rulesOf(board)
    changeRules(board, change)
    setShown(SHOWN)
    setPicked([])
    // What is left out can't stay picked, or nothing would be left.
    const out = leftOut(rulesOf(board), WHOLE, "repo")
    if (repos.some((n) => out.includes(n))) pickRepos(repos.filter((n) => !out.includes(n)))
    if (text) say(text, { undo: () => changeRules(board, () => before) })
  }
  const leaveRepo = (name: string) => editRules((all) => toggleOut(all, WHOLE, { field: "repo", values: [name] }))
  const leaveLabel = (label: string) => editRules((all) => toggleOut(all, WHOLE, factOfLabel(label)))
  function setPanel(panel: string, change: Partial<PanelView>) {
    toTop(panel)
    setShown(SHOWN)
    // An order of one's own begins with the one on screen.
    const order = change.repoSort === "own" && !saved.repos?.order.length && lists ? { order: lists.repos.map((r) => r.name) } : {}
    setSaved((all) => ({ ...all, [panel]: { ...PLAIN, ...all[panel], ...order, ...change } }))
  }
  const orderRepos = (names: string[]) =>
    setSaved((all) => {
      const before = all.repos ?? PLAIN
      return { ...all, repos: { ...before, order: fillOrder(before.order, names) } }
    })
  // The filters go on with the new name of a label, and with the old one where another repo still has it.
  function carryLabel(repo: string, from: string, to: string) {
    const stays = [...everyIssue.values()].some((i) => i.repo !== repo && i.labels?.some((l) => l.name === from))
    const swap = (labels: string[]) => (labels.includes(from) ? [...new Set(labels.flatMap((l) => (l === from ? (stays ? [from, to] : [to]) : [l])))] : labels)
    setSaved((all) => Object.fromEntries(Object.entries(all).map(([panel, v]) => [panel, { ...v, labels: swap(v.labels) }])))
    changeRules(board, (all) => renameIn(all, from, to, stays))
  }
  const panels = state ? layout.panels.filter((p) => !repoOf(p) || known.has(repoOf(p)!)) : layout.panels
  const shownPanels = panels.length ? panels : BOARD.panels

  // The numbers at the top: of everything, or of what the filters of the whole board leave.
  const day = new Date().toDateString()
  const statTotal = useMemo(() => (onStats && narrowed && statRows ? totalsOf(statRows, repos, choices.labels, view.q, Math.floor(Date.now() / 60_000)) : null), [onStats, narrowed, statRows, repos, choices.labels, view.q, day])
  const isCounting = narrowed && (onStats ? !statTotal : hasStats && !!lists?.total.isCounted && !past.rows && !past.failed && h !== "" && !status.bad)
  const total = isCounting ? null : (statTotal ?? lists?.total ?? null)
  const isClosed = !onStats && !!lists?.total.isClosed
  const all = useMemo(() => (state ? countRepos(state, [], 0).total.open : 0), [state])
  const word = !narrowed ? "open" : isClosed ? "latest closes" : `of ${all} open`
  const title = target ? `${short(target.repo)} #${target.number}` : total ? `${total.open} ${isClosed ? word : `${word} issues`}` : "Issues"
  useEffect(() => void (document.title = title), [title])

  function issuesOf(panel: string, found: Lists) {
    const all = found.issues(panel)
    const q = finds[panel]
    return q ? all.filter((i) => isIn(q, i.repo, `#${i.number}`, i.title, i.by, ...(i.labels ?? []).map((l) => l.name))) : all
  }
  const reposOf = (found: Lists) => (finds.repos ? found.repos.filter((r) => isIn(finds.repos, r.name)) : found.repos)
  const around = !target ? [] : from === "stats" ? listed : lists && from !== "repos" ? issuesOf(from, lists) : []
  const at = around.findIndex((i) => sameIssue(i, target))
  const everyIssue = useMemo(() => new Map([...(state?.closed ?? []), ...(state?.rest ?? []), ...(state?.updates ?? [])].map((i) => [keyOf(i), i])), [state])
  const pickedIssues = picked.map((k) => everyIssue.get(k)).filter((i) => !!i)
  const canChange = pickedIssues.length > 0 && (guest || pickedIssues.every((i) => writable.has(i.repo)))
  const shownIssue = target ? (everyIssue.get(keyOf(target)) ?? around[at]) : undefined
  // An issue that leaves its list while it is open, such as by closing it, still has the next one after it.
  const place = useRef({ key: "", at: -1 })
  if (target && at >= 0) place.current = { key: keyOf(target), at }
  const left = target && at < 0 && place.current.key === keyOf(target) ? place.current.at : -1
  const before = around[(at >= 0 ? at : left) - 1]
  const after = at >= 0 ? around[at + 1] : around[left]
  function newIssue(repo = "") {
    openWindow({ what: "create", repo: [repo, repos.length === 1 ? repos[0] : "", target?.repo ?? "", lastRepo()].find((name) => writable.has(name)) ?? "" })
  }

  function pickRepos(next: string[]) {
    setShown(SHOWN)
    set({ repos: next })
  }
  function pressRepo(name: string) {
    clearFresh(`${name} ${state?.repos.find((r) => r.name === name)?.open}`)
    if (wide) return pickRepos(repos.length === 1 && repos[0] === name ? [] : [name])
    // With one list on screen, a picked repo leads to its issues.
    pickRepos([name])
    pager.to("updates")
  }
  function pressIssue(key: string, panel: string) {
    // On a touch screen there is no Ctrl, so a tap goes on with a selection.
    if (isPhone && picked.length) return setPicked(toggled(picked, key))
    const issue = everyIssue.get(key)
    if (!issue) return
    clearFresh(freshKey(issue, panel === "closed"))
    setPicked([])
    openIssue(issue, panel)
  }
  const repoPicks = usePicks(repos, pickRepos, pressRepo)
  const issuePicks = usePicks(picked, setPicked, pressIssue)

  const press = (e: PointerEvent<HTMLElement>, panel: string) => (panel === "repos" ? startMarquee(e, repos, pickRepos) : startMarquee(e, picked, setPicked))
  // A click on nothing clears what is picked, as on a desktop.
  const clickOutside = useRef<() => void>(() => {})
  clickOutside.current = () => {
    if (onStats) return
    if (picked.length) setPicked([])
    if (repos.length) pickRepos([])
  }
  useEffect(() => {
    let down = false
    const onDown = (e: globalThis.PointerEvent) => {
      // A click that closes a menu or a popover does only that.
      down = e.pointerType === "mouse" && e.button === 0 && !isCovered() && isOutside(e.target)
    }
    const onClick = (e: globalThis.MouseEvent) => {
      if (down && isOutside(e.target) && !e.ctrlKey && !e.metaKey && !e.shiftKey && !getSelection()?.toString()) clickOutside.current()
      down = false
    }
    addEventListener("pointerdown", onDown, true)
    addEventListener("click", onClick)
    return () => {
      removeEventListener("pointerdown", onDown, true)
      removeEventListener("click", onClick)
    }
  }, [])

  const setPanels = (next: string[]) => setLayout((l) => ({ ...l, panels: next }))
  const togglePanel = (id: string) => {
    const next = toggled(layout.panels, id)
    setPanels(next.length ? next : BOARD.panels)
  }
  const pin = (repos: string[]) => setPanels([...new Set([...layout.panels, ...repos.map((n) => `repo:${n}`)])])

  const whole = rulesIn(rules, WHOLE)
  // What is not a filter of the board, but not as it comes either.
  const options = onStats ? FILTERS.filter((f) => f !== "labels" && choices[f] !== CHOICES[f]).length : Number(!view.hasOpen)
  const filters = [repos.length > 0, ...(onStats ? [choices.labels.length > 0] : [view.kind !== DEFAULTS.kind, view.today])].filter(Boolean).length + options
  // The rules stay on the list of rules, turned off. With `options` everything is as it comes, and with `panels` in each panel too.
  function clearFilters(options = false, panels = false) {
    const [wasView, wasChoices, wasSaved, wasRules] = [view, choices, saved, rulesOf(board)]
    if (panels) setSaved((all) => Object.fromEntries(Object.entries(all).map(([panel, v]) => [panel, { ...v, ...UNFILTERED }])))
    if (onStats) {
      set({ q: "", repos: [] })
      choose(options ? Object.fromEntries(FILTERS.map((f) => [f, CHOICES[f]])) : { labels: [] })
    } else set({ q: "", repos: [], kind: DEFAULTS.kind, today: false, ...(options && { hasOpen: true }) })
    changeRules(board, (all) => all.map((r) => (r.off || !r.in.includes(WHOLE) ? r : r.in.length > 1 ? { ...r, in: r.in.filter((p) => p !== WHOLE) } : { ...r, off: true })))
    setShown(SHOWN)
    setPicked([])
    const undo = () => {
      const { q, repos, kind, today, hasOpen } = wasView
      set({ q, repos, kind, today, hasOpen })
      setChoices(wasChoices)
      if (panels) setSaved(wasSaved)
      changeRules(board, () => wasRules)
    }
    say("Filters cleared", { undo })
  }

  // What the keys are about: the open issue, what is selected or the card with the focus.
  const cardIssue = () => everyIssue.get(focusedCard()?.dataset.key ?? "")
  const open = () => mine.current ?? shownIssue
  const isRepos = (card: Element) => card.closest("[data-list]")?.getAttribute("data-list") === "repos"
  function change(run: (issues: Issue[]) => void, one = false) {
    const card = cardIssue()
    const about = target ? open() : one ? (card ?? (pickedIssues.length === 1 ? pickedIssues[0] : undefined)) : undefined
    const issues = about ? [about] : target ? [] : !one && pickedIssues.length ? pickedIssues : !one && card ? [card] : []
    const no = guest ? "" : target ? !mine.current && target.repo : issues.find((i) => !writable.has(i.repo))?.repo
    if (no) return say(waiting ? WAITING : `The issues of ${short(no)} cannot be changed from here`, { bad: !waiting })
    if (!issues.length) return say(one && pickedIssues.length > 1 ? "This works with one issue at a time" : "Go to an issue first, with J and K")
    if (askLogin()) return
    run(issues)
  }
  function goTo(to: Page) {
    if (!pages.includes(to)) return false
    aim.current = { panel: to === "stats" ? "" : to, until: Date.now() + 3_000 }
    if (to === "stats" || !wide || onStats) {
      const next = wide && to !== "stats" ? "repos" : to
      // Another page also leaves the open issue.
      if (next !== page) pager.to(next)
      else if (target) closeIssue()
    } else if (target) closeIssue()
    if (wide && to !== "stats" && !layout.panels.includes(to)) togglePanel(to)
    goWanted()
  }
  function goWanted() {
    const { panel, until } = aim.current
    if (!panel || document.querySelector("[data-issue]")) return false
    const isThere = focusPanel(panel)
    if (isThere || Date.now() > until) aim.current = { panel: "", until: 0 }
    return isThere
  }
  useEffect(() => void goWanted())
  // The focus goes to the card of the issue that was open last, also after going on to others in it.
  const lastOpen = useRef({ key: "", from: "" })
  if (target) lastOpen.current = { key: keyOf(target), from }
  function backToLists() {
    // A double click on a card opens and closes the issue, and its title is being edited now.
    if (document.querySelector("[data-list] [data-edit]")) return
    if (!goWanted()) focusKey(lastOpen.current.from, lastOpen.current.key)
  }
  useCardFocus()
  // The first click of a double click opens the issue. It makes way for the title in the list.
  useEffect(() => {
    if (!target) return
    const makeWay = () => history.state?.depth && document.querySelector("[data-list] [data-edit]") && closeIssue()
    makeWay()
    document.addEventListener("focusin", makeWay)
    return () => document.removeEventListener("focusin", makeWay)
  })

  const does: Partial<Record<KeyId, (e: KeyboardEvent) => boolean | void>> = {
    commands: () => setCommands(!commands),
    help: () => setHelping(true),
    find: () => {
      if (target) return false
      if (onStats) return setCommands(true)
      const panel = (focusedCard() ?? document.querySelector("[data-list]:hover"))?.closest<HTMLElement>("[data-panel]")?.dataset.panel ?? (wide ? shownPanels[0] : page)
      setFinds((all) => ({ ...all, [panel]: all[panel] ?? "" }))
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-find="${CSS.escape(panel)}"]`)?.select())
    },
    toRepos: () => goTo("repos"),
    toUpdates: () => goTo("updates"),
    toClosed: () => goTo("closed"),
    toStats: () => goTo("stats"),
    next: (e) => step(1, e),
    previous: (e) => step(-1, e),
    left: (e) => stepAside(-1, e),
    right: (e) => stepAside(1, e),
    peek: (e) => {
      const card = focusedCard()
      if (target || !card || isRepos(card)) return false
      if (!isPeekShut(e)) peekAt(card)
    },
    back: (e) => {
      if (target) return false
      if (isPeekShut(e)) return
      if (picked.length) return setPicked([])
      if (Object.keys(finds).length) return setFinds({})
      if (!repos.length) return false
      pickRepos([])
    },
    pick: () => {
      const card = focusedCard()
      if (target || !card) return false
      ;(isRepos(card) ? repoPicks : issuePicks).pick(card)
    },
    pickTo: () => {
      const card = focusedCard()
      if (target || !card) return false
      ;(isRepos(card) ? repoPicks : issuePicks).pickTo(card)
    },
    pickAll: () => {
      const list = document.activeElement?.closest("[data-list]") ?? document.querySelector("[data-list]:hover")
      if (target || !list) return false
      if (isRepos(list)) pickRepos(keysIn(list))
      else setPicked(keysIn(list))
    },
    create: () => {
      const card = focusedCard()
      if (!guest && !writable.size) return say(waiting ? WAITING : "No repo that you may write issues in", { bad: !waiting })
      newIssue(card && !target ? (isRepos(card) ? card.dataset.key : cardIssue()?.repo) : "")
    },
    rename: () =>
      change(([issue]) => {
        if (target) return void startEditing(document.querySelector("[data-issue]"))
        const key = keyOf(issue)
        startEditing(focusedCard() ?? document.querySelector(`[data-list] [data-key="${CSS.escape(key)}"]`))
      }, true),
    reply: () =>
      change(([issue]) => {
        setReplyTo(keyOf(issue))
        if (!target) openIssue(issue, focusedCard()?.closest<HTMLElement>("[data-panel]")?.dataset.panel ?? from)
      }, true),
    assign: () => change((issues) => openWindow({ what: "people", issues })),
    labels: () => change((issues) => openWindow({ what: "labels", issues })),
    priority: () => change((issues) => openWindow({ what: "labels", issues, only: "priority" })),
    type: () => change((issues) => openWindow({ what: "labels", issues, only: "type" })),
    state: () => change((issues) => (issues.some((i) => i.state === "OPEN") ? openWindow({ what: "close", issues, then: () => setPicked([]) }) : void reopenIssues(issues))),
    undo: () => {
      if (!note?.undo) return false
      note.undo()
    },
    copy: () => {
      if (getSelection()?.toString()) return false
      const card = focusedCard()
      const text = target ? urlOf(target) : pickedIssues.length > 1 ? linesOf(pickedIssues) : (pickedIssues[0] ?? cardIssue())?.url || (card && isRepos(card) ? card.dataset.key : "")
      if (!text) return false
      copy(text)
    },
    github: () => {
      const card = focusedCard()
      const url = target ? urlOf(target) : (cardIssue() ?? (pickedIssues.length === 1 ? pickedIssues[0] : undefined))?.url || (card && isRepos(card) ? `https://github.com/${card.dataset.key}/issues` : "")
      if (!url) return false
      visit(url)
    },
  }
  function step(by: 1 | -1, e: KeyboardEvent) {
    // The arrows scroll a text. Between the cards they have their place in `usePicks`.
    if (e.key.startsWith("Arrow")) return false
    if (!target) {
      if (!stepCard(by)) return false
      if (isPeekShut(e)) peekAt(focusedCard())
      return
    }
    const to = by > 0 ? after : before
    if (to) openIssue(to, from, true)
  }
  function stepAside(by: 1 | -1, e: KeyboardEvent) {
    if (target || onStats || (e.key.startsWith("Arrow") && !focusedCard())) return false
    if (wide) return stepPanel(by)
    const to = pages[pages.indexOf(page) + by]
    if (to) goTo(to)
  }
  const keys = useRef<(id: KeyId, e: KeyboardEvent) => boolean | void>(() => {})
  keys.current = (id, e) => {
    // The command menu closes with the key that opened it.
    if (isBehind() && !(id === "commands" && commands)) return false
    return does[id]?.(e)
  }
  useEffect(() => listenToKeys(KEYS, (id, e) => keys.current(id, e)), [])

  const labels = useMemo(() => labelsIn(past.rows ?? [], repos).map(([label]) => label), [past.rows, repos])
  const { pull, busy } = usePull(refresh, isPhone)

  // Changes twice a minute, which brings the times in the rows up to date.
  const now = Math.floor(Date.now() / 30_000)
  useEffect(() => pruneEdits(read), [read, edits, now])
  const isPicked = new Set(picked)

  function list(panel: string, found: Lists) {
    const repoRow = (r: Repo) => <RepoRow key={r.name} repo={r} fresh={fresh.get(`${r.name} ${counts.get(r.name)}`)} on={repos.includes(r.name)} isClosed={isClosed} now={now} />
    if (panel === "repos")
      return reposOf(found).length ? (
        <Rows
          kind="repos"
          panel={panel}
          picks={repoPicks}
          menu={(key) => {
            const names = repos.length > 1 && repos.includes(key) ? repos : [key]
            return (
              <RuleMenu choices={choicesOfRepos(names)} panel={panel} name={nameOf(layout, panel)} onRules={editRules}>
                {(items) => (
                  <RepoMenu names={names} picked={repos} wide={wide} onPick={pickRepos} onPin={pin} onCopy={copy}>
                    {items}
                  </RepoMenu>
                )}
              </RuleMenu>
            )
          }}
        >
          {views.repos?.repoSort === "own" ? (
            <OwnOrder names={reposOf(found).map((r) => r.name)} onOrder={orderRepos}>
              {(name) => repoRow(found.repos.find((r) => r.name === name)!)}
            </OwnOrder>
          ) : (
            reposOf(found).map(repoRow)
          )}
        </Rows>
      ) : (
        <Nothing />
      )
    const issues = issuesOf(panel, found)
    const closed = panel === "closed"
    // The time in a row is the one it is sorted by.
    const byAge = views[panel]?.sort === "newest" || views[panel]?.sort === "oldest"
    const timeOf = (i: Issue) => (byAge ? (i.createdAt ?? i.updatedAt) : closed ? i.closedAt : i.updatedAt)
    if (!issues.length) return <Nothing />
    return (
      <>
        <Rows
          kind="issues"
          panel={panel}
          picks={issuePicks}
          className={LIST_LOOK[view.layout]}
          menu={(key) => {
            const issue = everyIssue.get(key)
            if (!issue) return null
            const issues = isPicked.has(key) && pickedIssues.length > 1 ? [issue, ...pickedIssues.filter((i) => i !== issue)] : [issue]
            return (
              <RuleMenu choices={choicesOfIssues(issues)} panel={panel} name={nameOf(layout, panel)} onRules={editRules}>
                {(items) => (
                  <IssueMenu
                    issues={issues}
                    isPicked={isPicked.has(key)}
                    wide={wide}
                    onOpen={(i) => openIssue(i, panel)}
                    onToggle={(i) => setPicked(toggled(picked, keyOf(i)))}
                    onOnly={(repo) => pickRepos([repo])}
                    onPin={pin}
                    onCopy={copy}
                    onClosed={() => isPicked.has(key) && setPicked([])}
                  >
                    {items}
                  </IssueMenu>
                )}
              </RuleMenu>
            )
          }}
        >
          {issues.slice(0, shown).map((i) => (
            <IssueItem
              // The same row after a change, so that a title goes on being edited.
              key={i.url}
              issue={i}
              time={timeOf(i)}
              note={byAge ? "opened" : closed ? undefined : i.what}
              fresh={fresh.get(freshKey(i, closed))}
              layout={view.layout}
              comments={view.comments}
              oneRepo={repos.length === 1 || !!repoOf(panel)}
              on={from === panel && sameIssue(i, target)}
              picked={isPicked.has(keyOf(i))}
              now={now}
            />
          ))}
        </Rows>
        {issues.length > shown && (
          <Button data-more="" variant="ghost" className="mt-1 h-11 w-full text-muted-foreground" onClick={() => setShown(shown + SHOWN)}>
            Show more
          </Button>
        )}
      </>
    )
  }

  const find = (panel: string) => panel in finds && <PanelFind panel={panel} name={nameOf(layout, panel)} text={finds[panel]} onText={(text) => setFinds(({ [panel]: _, ...rest }) => (text === null ? rest : { ...rest, [panel]: text }))} />

  // The rules of a panel and what they hide. Without a toolbar those of the whole board are here too.
  function ruleBar(panel: string, found: Lists | null) {
    if (found !== lists || !rulesIn(rules, panel).length) return null
    return (
      <div className="flex flex-wrap items-center gap-1 px-1 pb-1 empty:hidden max-md:gap-2 max-md:px-2 max-md:pb-2">
        {[...(wide ? [] : [WHOLE]), ...(panel === WHOLE ? [] : [panel])].map((place) => (
          <RuleChips key={place} rules={rules} place={place} onRules={editRules} onEdit={(rule) => setOpening({ place, rule })} className="h-7 text-xs" />
        ))}
        {found && panel !== WHOLE && <HiddenCount hidden={found.hidden(panel)} on={peeked === panel} onPeek={(on) => setPeeked(on ? panel : "")} />}
      </div>
    )
  }

  const switches = (
    <div>
      <Toggle text="Only repos with open issues" on={view.hasOpen} onChange={(hasOpen) => set({ hasOpen })} />
      <Toggle text="Only changed today" on={view.today} onChange={(today) => set({ today })} />
      <Toggle text="Latest comment" on={view.comments} disabled={view.layout === "compact"} onChange={(comments) => set({ comments })} />
    </div>
  )
  const stats = (
    <Suspense fallback={<SkeletonBox width="100%" height={480} radius={12} />}>
      {!wide && ruleBar(WHOLE, lists)}
      {isBeyondStats(rulesIn(rules, WHOLE)) && <p className="pb-3 text-sm text-pretty text-muted-foreground max-lg:px-2">The stats know the people and titles of open issues only, so rules about them do not count for older closed ones.</p>}
      <StatsPage
        rows={statRows}
        why={h === "" ? "The stats are being counted. This takes a few minutes the first time." : past.failed ? "The stats could not be loaded. Trying again." : ""}
        choices={choices}
        set={choose}
        repos={repos}
        onRepos={pickRepos}
        q={view.q}
        target={from === "stats" ? target : null}
        onIssue={(issue, list) => {
          setListed(list)
          openIssue(issue, "stats")
        }}
        now={now}
      />
    </Suspense>
  )
  // What the page was searched for. The search itself is in the command menu.
  const searched = view.q && (
    <Button variant="ghost" className={wide ? "max-w-full min-w-0 bg-foreground/10 font-normal" : CHIP} aria-label={`Clear the search for ${view.q}`} onClick={() => set({ q: "" })}>
      <SearchIcon />
      <span className="max-w-40 truncate">{view.q}</span>
      <XIcon />
    </Button>
  )
  const foundIn = (data: State) => (data === state && lists ? lists : listsOf(data, DEFAULTS, {}))
  const countOf = (panel: string, found: Lists) => (panel === "repos" ? reposOf(found) : issuesOf(panel, found)).length
  const tools = (panel: string, found: Lists) => <PanelFilter panel={panel} view={views[panel] ?? PLAIN} lists={found} names={names} rules={rules} onChange={(change) => setPanel(panel, change)} onOut={(fact) => editRules((all) => toggleOut(all, panel, fact))} onRules={() => setOpening({ place: panel })} />
  // The form takes the place of the lists until there is something to show.
  const start = !state && (!hasFeed ? !board : !!error && !!board)

  // A phone has room for the numbers or for a time. Everything else shows as the dot and the line below.
  const isTime = !status.why && /^\d/.test(status.text)

  return (
    <BoardName value={board}>
      <Owners value={owners}>
        <OpenCounts value={counts}>
          <div className="mx-auto flex min-h-dvh max-w-[1800px] flex-col gap-3 px-[max(1rem,env(safe-area-inset-left))] pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] lg:h-dvh lg:gap-4 lg:px-6 lg:pt-6 lg:pb-6">
            {isPhone && (pull > 0 || busy) && (
              <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center pt-[env(safe-area-inset-top)]">
                <span className="mt-3 flex size-10 items-center justify-center rounded-full bg-popover shadow-md" style={busy ? undefined : { transform: `translateY(${pull * 28 - 28}px) rotate(${pull * 270}deg)`, opacity: pull }}>
                  <LoaderCircleIcon className={cn("size-5", busy && "animate-spin")} />
                </span>
              </div>
            )}

            <header className="flex items-center gap-x-4">
              {/* A phone has both lines of a filtered number next to it. */}
              <div className={cn("flex min-w-0 items-baseline gap-3 max-sm:gap-2", narrowed && "max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)] max-sm:items-center max-sm:gap-y-0")}>
                <h1 className={cn("flex items-baseline gap-2", narrowed && "max-sm:contents")}>
                  {start ? (
                    <span className="text-3xl font-semibold tracking-tight">Issues</span>
                  ) : (
                    <>
                      <span className={cn("text-3xl font-semibold tracking-tight tabular-nums", narrowed && "max-sm:row-span-2")}>{total ? total.open : "–"}</span>{" "}
                      <span className={cn("text-sm", narrowed ? "truncate tabular-nums max-sm:text-xs" : can && "max-sm:sr-only")}>{word}</span>
                    </>
                  )}
                </h1>
                {wide && narrowed && !start && (
                  <Button variant="ghost" size="icon" className="-mx-1 size-8 self-center text-muted-foreground" aria-label="Clear the filters" data-tip="Clear the filters" onClick={() => clearFilters()}>
                    <XIcon />
                  </Button>
                )}
                {total && (
                  <span className={cn("flex items-baseline gap-1.5", isTime && "max-sm:hidden")} data-tip={`${total.opened} opened today\n${total.closed} closed today`}>
                    <Change n={total.opened} />
                    <Change n={total.closed} closed />
                    <span className="text-xs text-muted-foreground max-sm:hidden">today</span>
                  </span>
                )}
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-2 max-sm:-mr-2 max-sm:gap-0">
                <Button
                  variant="ghost"
                  className={cn("gap-1.5 px-2 text-xs font-normal max-md:h-11", status.bad && "text-destructive hover:text-destructive")}
                  data-tip={["Refresh", status.why, state?.note].filter(Boolean).join("\n")}
                  onClick={refresh}
                >
                  <span className={cn("size-1.5 shrink-0 rounded-full", status.bad ? "bg-destructive" : status.text === "Live" ? "bg-open" : "bg-muted-foreground")} />
                  <span role="status" className={cn("max-w-48 truncate", !isTime && "max-sm:sr-only")}>
                    {status.text}
                  </span>
                </Button>
                {!start && (
                  <Button variant="ghost" size="icon" className="max-md:size-11" aria-label="Search" data-tip="Search" {...keyHint("commands")} onClick={() => setCommands(true)}>
                    <SearchIcon />
                  </Button>
                )}
                {!start && (guest || writable.size > 0) && (
                  <Button variant="ghost" size="icon" className="max-md:size-11" aria-label="New issue" data-tip="New issue" {...keyHint("create")} onClick={() => newIssue()}>
                    <PlusIcon />
                  </Button>
                )}
                <SettingsMenu install={install} board={board} hasFeed={hasFeed} at={settings} onAt={setSettings} onBoard={openBoard} />
                <AccountMenu onBoard={openBoard} />
              </div>
            </header>
            {/* Fingers get no tooltip. */}
            {isPhone && !start && status.why && <p className="text-sm text-pretty text-muted-foreground">{status.why}</p>}

            {start ? (
              <main className="mx-auto w-full max-w-sm flex-1 space-y-6 py-10 md:py-20">
                <div className="space-y-1">
                  <h2 className="text-xl font-semibold tracking-tight">Every GitHub issue, live</h2>
                  <p className="text-sm text-muted-foreground">{error && board ? `${error}.` : "Open issues, new ones and closed ones across all repos of an account."}</p>
                </div>
                <BoardForm key={board} board={board} onBoard={openBoard} />
              </main>
            ) : (
              <>
                {wide && (
                  <div className="flex flex-wrap items-center gap-2">
                    {hasStats && (
                      <ToggleGroup type="single" aria-label="Page" className="mr-2" value={onStats ? "stats" : "lists"} onValueChange={(to) => to && pager.to(to === "stats" ? "stats" : "repos")}>
                        <ToggleGroupItem value="lists">
                          <Columns3Icon />
                          Lists
                        </ToggleGroupItem>
                        <ToggleGroupItem value="stats">
                          <ChartColumnIcon />
                          Stats
                        </ToggleGroupItem>
                      </ToggleGroup>
                    )}
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="ghost" className="max-w-52 min-w-0 font-normal" aria-label="Filter by repo">
                          <ListFilterIcon />
                          <span className="truncate">{repos.length === 0 ? "All repos" : repos.length === 1 ? short(repos[0]) : `${repos.length} repos`}</span>
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-80 p-1 pt-2">
                        <Picker names={names} picked={repos} onChange={pickRepos} out={leftOut(rules, WHOLE, "repo")} onOut={leaveRepo} />
                      </PopoverContent>
                    </Popover>
                    {onStats ? (
                      <>
                        <LabelsButton choices={choices} set={choose} labels={labels} out={labelsLeftOut(rules, WHOLE)} onOut={leaveLabel} />
                        <Periods choices={choices} set={choose} small={!roomy} />
                      </>
                    ) : (
                      <Select value={view.kind} onValueChange={(kind) => set({ kind: kind as View["kind"] })}>
                        <SelectTrigger aria-label="Kind of update">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(KINDS).map(([id, text]) => (
                            <SelectItem key={id} value={id}>
                              {text}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    <Pop
                      title={onStats ? "Stats options" : "View options"}
                      align="start"
                      className="w-80"
                      trigger={
                        <Button variant="ghost" className="font-normal">
                          <SlidersHorizontalIcon />
                          Options
                        </Button>
                      }
                    >
                      {onStats ? (
                        <StatsOptions choices={choices} set={choose} />
                      ) : (
                        switches
                      )}
                    </Pop>
                    <Button variant="ghost" className="font-normal" onClick={() => setOpening({ place: WHOLE })}>
                      <EyeOffIcon />
                      Rules
                    </Button>
                    {searched}
                    <RuleChips rules={rules} place={WHOLE} onRules={editRules} onEdit={(rule) => setOpening({ place: WHOLE, rule })} className="h-9" />
                    {options > 0 && (
                      <Button variant="ghost" className="text-muted-foreground" onClick={() => clearFilters(true)}>
                        Reset
                      </Button>
                    )}
                    <div className="ml-auto flex items-center gap-2">
                      {!onStats && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" className="font-normal">
                              <Columns3Icon />
                              Panels
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-56">
                            {[...Object.keys(LISTS), ...layout.panels.filter(repoOf)].map((id) => (
                              <DropdownMenuCheckboxItem key={id} checked={layout.panels.includes(id)} onCheckedChange={() => togglePanel(id)} onSelect={(e) => e.preventDefault()}>
                                <span className="truncate">{nameOf(layout, id)}</span>
                              </DropdownMenuCheckboxItem>
                            ))}
                            <DropdownMenuSeparator />
                            <DropdownMenuSub>
                              <DropdownMenuSubTrigger inset>Add a repo</DropdownMenuSubTrigger>
                              <DropdownMenuSubContent className="max-h-80 w-56 overflow-y-auto">
                                {names
                                  .filter((n) => !layout.panels.includes(`repo:${n}`))
                                  .map((n) => (
                                    <DropdownMenuItem key={n} onSelect={() => pin([n])}>
                                      <span className="truncate">{short(n)}</span>
                                    </DropdownMenuItem>
                                  ))}
                              </DropdownMenuSubContent>
                            </DropdownMenuSub>
                            <DropdownMenuItem inset onSelect={() => setLayout(BOARD)}>
                              Reset panels
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                      {onStats ? <ChartsOrTables choices={choices} set={choose} /> : <Layouts value={view.layout} onPick={(layout) => set({ layout })} />}
                    </div>
                  </div>
                )}

                {!wide && (
                  <div ref={pager.bar} className="pointer-events-none sticky top-0 z-30 -mx-4 space-y-2 px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
                    <div className={cn(FLOAT, "mx-auto flex max-w-xl items-center gap-1 rounded-full p-1")}>
                      <Tabs value={page} onValueChange={(p) => pager.to(p as Page)} className="min-w-0 flex-1">
                        <TabsList className="relative w-full rounded-full bg-transparent p-0 group-data-[orientation=horizontal]/tabs:h-11">
                          <span
                            ref={pager.mark}
                            aria-hidden
                            className="absolute inset-y-0 left-0 rounded-full bg-foreground/10 transition-transform duration-[320ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
                            style={{ ...pager.markStyle, width: `calc(100% / ${pages.length})` }}
                          />
                          {pages.map((p) => (
                            <TabsTrigger key={p} value={p} className="rounded-full capitalize data-[state=active]:bg-transparent group-data-[variant=default]/tabs-list:data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent">
                              {p}
                            </TabsTrigger>
                          ))}
                        </TabsList>
                      </Tabs>
                      <Pop
                        title={onStats ? "Filter the stats" : "Filter and view"}
                        open={filtering}
                        onOpenChange={setFiltering}
                        className="w-88"
                        action={
                          <Button variant="ghost" className="h-11" disabled={!filters && !narrowed} onClick={() => clearFilters(true)}>
                            Reset
                          </Button>
                        }
                        trigger={
                          <Button variant="ghost" size="icon" className="relative size-11 rounded-full" aria-label={filters ? `Filter, ${filters} on` : "Filter"}>
                            <SlidersHorizontalIcon />
                            {filters > 0 && <Badge className="absolute top-0.5 right-0.5 h-4 min-w-4 px-1 text-[10px] tabular-nums">{filters}</Badge>}
                          </Button>
                        }
                      >
                        {onStats ? (
                          <>
                            <ChartsOrTables choices={choices} set={choose} className="w-full [&>*]:flex-1" />
                            <StatsOptions choices={choices} set={choose} />
                            <div>
                              <p className="text-xs font-medium text-muted-foreground">Labels</p>
                              <Labels choices={choices} set={choose} labels={labels} out={labelsLeftOut(rules, WHOLE)} onOut={leaveLabel} className="-mx-3 w-[calc(100%+1.5rem)]" />
                            </div>
                          </>
                        ) : (
                          <>
                            <Layouts value={view.layout} onPick={(layout) => set({ layout })} className="h-11 w-full [&>*]:flex-1" />
                            {switches}
                            <Pick title="Updates" options={KINDS} value={view.kind} onPick={(kind) => set({ kind })} />
                          </>
                        )}
                        <More
                          text="Rules"
                          onClick={() => {
                            setFiltering(false)
                            setOpening({ place: WHOLE })
                          }}
                        >
                          {whole.length || "None"}
                        </More>
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">Repos</p>
                          <Picker names={names} picked={repos} onChange={pickRepos} out={leftOut(rules, WHOLE, "repo")} onOut={leaveRepo} className="-mx-3 w-[calc(100%+1.5rem)]" />
                        </div>
                      </Pop>
                    </div>
                    {(narrowed || view.q) && (
                      <div className="mx-auto flex max-w-xl flex-wrap gap-2">
                        {searched}
                        {repos.length > 0 && page !== "repos" && (
                          <Button variant="ghost" className={CHIP} aria-label="Show all repos" onClick={() => pickRepos([])}>
                            <span className="truncate">{repos.length === 1 ? short(repos[0]) : `${repos.length} repos`}</span>
                            <XIcon />
                          </Button>
                        )}
                        {/* The cross of the only filter does the same. */}
                        {filters - options + whole.length + Number(!!view.q) > (view.q || (repos.length > 0 && page !== "repos") ? 1 : 0) && (
                          <Button variant="ghost" className={CHIP} aria-label="Clear the filters" onClick={() => clearFilters()}>
                            Clear filters
                            <XIcon />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <Pictures>
                  <main className={cn("min-h-0 flex-1", wide && onStats ? "-mx-2 overflow-y-auto px-2 pb-2" : wide ? "overflow-clip [overflow-clip-margin:4px] [&>div]:h-full [&>div>div]:h-full [&_[skullet-ghost]]:h-full [&_[skullet-loading]]:h-full" : "-mx-4 touch-pan-y touch-pinch-zoom overflow-x-clip px-2")} {...pager.swipe}>
                    {wide && onStats ? (
                      stats
                    ) : wide ? (
                      <Skeleton data={state} sample={sample} label="Loading issues">
                        {(data) => {
                          const found = foundIn(data)
                          return (
                            <Panels board={layout} panels={shownPanels} onBoard={setLayout} countOf={(panel) => countOf(panel, found)} tools={(panel) => tools(panel, found)} onPress={press}>
                              {(panel) => (
                                <>
                                  {find(panel)}
                                  {ruleBar(panel, found)}
                                  {list(panel, found)}
                                </>
                              )}
                            </Panels>
                          )
                        }}
                      </Skeleton>
                    ) : (
                      <div ref={pager.track} className="relative">
                        {pager.panes.map((pane) => (
                          <div key={pane.page} {...pane.props} onPointerDown={(e) => pane.page !== "stats" && press(e, pane.page)}>
                            {pane.page === "stats" ? (
                              stats
                            ) : (
                              <Skeleton data={state} sample={sample} label="Loading issues">
                                {(data) => {
                                  const found = foundIn(data)
                                  const n = countOf(pane.page, found)
                                  return (
                                    <>
                                      <div className="flex h-11 items-center gap-2 pl-3 text-xs text-muted-foreground md:pr-1">
                                        <span className="shrink-0 tabular-nums">
                                          {n} {pane.page === "repos" ? (n === 1 ? "repo" : "repos") : n === 1 ? "issue" : "issues"}
                                        </span>
                                        {tools(pane.page, found)}
                                      </div>
                                      {find(pane.page)}
                                      {ruleBar(pane.page, found)}
                                      {list(pane.page, found)}
                                    </>
                                  )
                                }}
                              </Skeleton>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </main>
                  <Peek find={(key) => everyIssue.get(key)} repos={known} onOpen={(to) => openIssue(to)} />
                </Pictures>
              </>
            )}

            {(pickedIssues.length > 0 || note) && (
              <div className="pointer-events-none fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex justify-center">
                <div className="pointer-events-auto flex items-center gap-1 rounded-xl bg-popover p-1.5 pl-4 text-sm shadow-lg ring-1 ring-foreground/5" role="status">
                  {note ? (
                    <NoteText />
                  ) : (
                    <>
                      <span className="mr-2 whitespace-nowrap tabular-nums">
                        {pickedIssues.length}
                        <span className={cn(canChange && "max-sm:sr-only")}> selected</span>
                      </span>
                      {canChange &&
                        [
                          ...(pickedIssues.some((i) => i.state === "OPEN") ? [{ text: "Close", key: "state" as const, Icon: CircleCheckIcon, run: () => openWindow({ what: "close", issues: pickedIssues, then: () => setPicked([]) }) }] : []),
                          { text: "Labels", key: "labels" as const, Icon: TagIcon, run: () => openWindow({ what: "labels", issues: pickedIssues }) },
                          { text: "Assign", key: "assign" as const, Icon: UserPlusIcon, run: () => openWindow({ what: "people", issues: pickedIssues }) },
                        ].map(({ text, key, Icon, run }) => (
                          <Button key={text} variant="ghost" className="max-sm:size-11 max-sm:px-0 max-md:h-11" aria-label={text} data-tip={text} {...keyHint(key)} onClick={run}>
                            <Icon />
                            <span className="max-sm:hidden">{text}</span>
                          </Button>
                        ))}
                      <Button variant="ghost" className={cn("max-md:h-11", canChange && "max-sm:size-11 max-sm:px-0")} aria-label="Copy links" onClick={() => copy(linksOf(pickedIssues))}>
                        <LinkIcon />
                        <span className={cn(canChange && "max-sm:hidden")}>Links</span>
                      </Button>
                      <Button variant="ghost" className={cn("max-md:h-11", canChange && "max-sm:hidden")} onClick={() => copy(linesOf(pickedIssues))} data-tip="Copy titles and links" {...keyHint("copy")}>
                        <CopyIcon />
                        List
                      </Button>
                      <Button variant="ghost" size="icon" className="max-md:size-11" aria-label="Clear selection" data-tip="Clear" {...keyHint("back")} onClick={() => setPicked([])}>
                        <XIcon />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}

            <CommandMenu
              open={commands}
              onOpenChange={setCommands}
              data={state}
              view={{ ...view, repos }}
              sort={(views.repos ?? PLAIN).repoSort}
              onSort={(repoSort) => setPanel("repos", { repoSort })}
              panels={layout.panels}
              set={set}
              onIssue={(to) => openIssue(to)}
              onRepo={(name) => {
                pickRepos([name])
                if (!wide && !onStats) pager.to("updates")
              }}
              onPanel={togglePanel}
              onResetPanels={() => setLayout(BOARD)}
              onResetFilters={() => clearFilters(true, !onStats)}
              onBoards={() => setSettings({ open: true, accounts: true })}
              other={hasStats ? (onStats ? "Lists" : "Stats") : null}
              onOther={() => pager.to(onStats ? "repos" : "stats")}
              onClearFresh={() => clearFresh()}
              about={pickedIssues.length ? pickedIssues : shownIssue ? [shownIssue] : []}
              onNew={() => newIssue()}
              onKeys={() => setHelping(true)}
            />
            <IssuePanel
              target={target}
              issue={shownIssue}
              repos={known}
              prev={before}
              next={after}
              onStep={(to) => openIssue(to, from, true)}
              onOpen={(to) => openIssue(to)}
              onLabel={(issue, label, to) => renameLabel(issue.repo, label, to, everyIssue.has(keyOf(issue)) ? [...everyIssue.values()] : [issue, ...everyIssue.values()], (old, now) => carryLabel(issue.repo, old, now))}
              onClose={closeIssue}
              mineRef={mine}
              replyTo={replyTo}
              onReply={() => setReplyTo("")}
              onGone={backToLists}
            />
            <RuleWindow at={opening} onAt={setOpening} rules={rules} onRules={editRules} layout={layout} repos={state?.repos ?? []} issues={[...everyIssue.values()]} path={pathFor(board, "repos")} />
            <ChangeWindow listed={[...everyIssue.values()]} onOpen={(to) => openIssue(to)} />
            <KeyWindow open={helping} onOpenChange={setHelping} />
            <Tips />
          </div>
        </OpenCounts>
      </Owners>
    </BoardName>
  )
}

const Nothing = () => <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches the filters.</p>

function Toggle({ text, on, disabled, onChange }: { text: ReactNode; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <Label className="flex min-h-9 items-center justify-between gap-3 font-normal max-lg:min-h-11">
      {text}
      <Switch checked={on} disabled={disabled} onCheckedChange={onChange} />
    </Label>
  )
}

function Layouts({ value, onPick, className }: { value: View["layout"]; onPick: (layout: View["layout"]) => void; className?: string }) {
  return (
    <ToggleGroup type="single" aria-label="View" className={className} value={value} onValueChange={(layout) => layout && onPick(layout as View["layout"])}>
      {(Object.keys(LAYOUTS) as View["layout"][]).map((id) => {
        const Icon = LAYOUT_ICONS[id]
        return (
          <ToggleGroupItem key={id} value={id} aria-label={LAYOUTS[id]} data-tip={LAYOUTS[id]}>
            <Icon />
          </ToggleGroupItem>
        )
      })}
    </ToggleGroup>
  )
}
