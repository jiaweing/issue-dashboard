import { AlignJustifyIcon, CheckIcon, ExternalLinkIcon, LayoutGridIcon, ListIcon, LockIcon, MessageSquareIcon, MoonIcon, Rows2Icon, SearchIcon, SlidersHorizontalIcon, SmartphoneIcon, SunIcon, XIcon } from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { Skeleton } from "skullet/react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { IssuePanel, Tags } from "@/issue-panel"
import { ago, type Answer, type Issue, isPlainClick, type Repo, short, type State, type Target } from "@/lib/issues"
import { cn } from "@/lib/utils"

const REFRESH_MS = 10_000
const SHOWN = 80

const SORTS = { open: "Most open", updatedAt: "Latest activity", opened: "Most opened today", closed: "Most closed today", name: "Name" }
const KINDS = { all: "All updates", opened: "Only opened", OPEN: "Only still open", closed: "Only closed" }
const LAYOUTS = { list: "List", cards: "Cards", grid: "Grid", compact: "Compact" }
const LAYOUT_ICONS = { list: ListIcon, cards: Rows2Icon, grid: LayoutGridIcon, compact: AlignJustifyIcon }
const DEFAULTS = {
  q: "",
  repo: "all",
  kind: "all" as keyof typeof KINDS,
  sort: "open" as keyof typeof SORTS,
  hasOpen: true,
  today: false,
  layout: "list" as keyof typeof LAYOUTS,
  comments: true,
}
type View = typeof DEFAULTS

const PAGES = { repos: "/", updates: "/updates", closed: "/closed" }
type Page = keyof typeof PAGES
type Route = { page: Page; target: Target | null; from: "updates" | "closed" }

// An open issue has its own address. The history entry remembers the list behind it and how far back that is.
function routeNow(): Route {
  const found = /^\/([\w.-]+\/[\w.-]+)\/(\d+)$/.exec(location.pathname)
  const page = (Object.keys(PAGES) as Page[]).find((p) => PAGES[p] === location.pathname) ?? history.state?.page ?? (found ? "updates" : "repos")
  return { page, target: found && { repo: found[1], number: Number(found[2]) }, from: history.state?.from ?? (page === "closed" ? "closed" : "updates") }
}
// A shared issue link gets the list behind it, so Back and Close lead there.
function firstRoute(): Route {
  const route = routeNow()
  if (route.target && !history.state?.depth) {
    const address = location.pathname + location.hash
    history.replaceState(null, "", PAGES.updates)
    history.pushState({ page: "updates", from: "updates", depth: 1 }, "", address)
  }
  return route
}

const sample: State = {
  repos: Array.from({ length: 12 }, (_, i) => ({ name: `owner/repository-${i}`, url: `#r${i}`, isPrivate: false, open: 120, updatedAt: "", opened: 4, closed: 9 })),
  updates: Array.from({ length: 12 }, (_, i) => ({ repo: "owner/repository", number: 1000 + i, title: "A short line that says what the issue is about", url: `#u${i}`, state: "OPEN", what: "opened", updatedAt: new Date().toISOString(), closedAt: null, comments: 2 })),
  closed: Array.from({ length: 12 }, (_, i) => ({ repo: "owner/repository", number: 1000 + i, title: "A short line that says what the issue is about", url: `#c${i}`, state: "CLOSED", what: "closed", updatedAt: new Date().toISOString(), closedAt: new Date().toISOString() })),
}

const keyOf = (i: Issue, time: string | null) => `${i.url} ${time}`

function loadView(): View {
  try {
    const view = { ...DEFAULTS, ...JSON.parse(localStorage.getItem("issues-view") ?? "{}") }
    if (!(view.kind in KINDS)) view.kind = DEFAULTS.kind
    if (!(view.sort in SORTS)) view.sort = DEFAULTS.sort
    if (!(view.layout in LAYOUTS)) view.layout = DEFAULTS.layout
    return view
  } catch {
    return DEFAULTS
  }
}

// Asks every 10 seconds while the page is on screen. Unchanged numbers are not sent again.
function useIssues() {
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [state, setState] = useState<State | null>(null)
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [offline, setOffline] = useState(false)
  const [, tick] = useState(0)
  const shownSince = useRef(Date.now())

  useEffect(() => {
    let timer = 0
    let stopped = false
    let version = ""
    let known: Set<string> | null = null

    async function unlock() {
      const key = /^#key=(.+)$/.exec(location.hash)?.[1]
      if (!key) return
      history.replaceState(history.state, "", location.pathname)
      await fetch("/api/unlock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) })
    }
    async function ask() {
      clearTimeout(timer)
      if (stopped || document.hidden) return
      try {
        const res = await fetch(`/api/state?v=${encodeURIComponent(version)}`, { signal: AbortSignal.timeout(15_000) })
        if (!res.ok) throw new Error(String(res.status))
        const next: Answer = await res.json()
        if (stopped) return
        setAnswer(next)
        setOffline(false)
        if (next.state) {
          const keys = new Set([
            ...next.state.repos.map((r) => `${r.name} ${r.open}`),
            ...next.state.updates.map((i) => keyOf(i, i.updatedAt)),
            ...next.state.closed.map((i) => `closed ${keyOf(i, i.closedAt)}`),
          ])
          const before = known
          setFresh(before ? new Set([...keys].filter((k) => !before.has(k))) : new Set())
          known = keys
          version = next.v
          setState(next.state)
        }
      } catch {
        if (!stopped) setOffline(true)
      }
      tick((n) => n + 1)
      clearTimeout(timer)
      timer = window.setTimeout(ask, REFRESH_MS)
    }
    const onShow = () => {
      if (document.hidden) return
      shownSince.current = Date.now()
      ask()
    }
    document.addEventListener("visibilitychange", onShow)
    unlock().catch(() => {}).then(ask)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onShow)
    }
  }, [])

  const late = !answer?.at || Date.now() - Date.parse(answer.at) > 75_000
  const justOpened = Date.now() - shownSince.current < 45_000
  const status = offline
    ? { text: "No connection", bad: true }
    : !answer
      ? { text: "Connecting", bad: false }
      : answer.error
        ? { text: "GitHub is not answering", bad: true }
        : late
          ? justOpened
            ? { text: "Updating", bad: false }
            : { text: answer.at ? `Last update ${ago(answer.at)} ago` : "No data yet", bad: true }
          : { text: "Live", bad: false }
  return { state, fresh, status, phone: answer?.phone }
}

function Change({ n, closed }: { n: number; closed?: boolean }) {
  return (
    <span className={cn("text-xs tabular-nums", n ? (closed ? "text-closed" : "text-open") : "text-muted-foreground")}>
      {closed ? "−" : "+"}
      {n}
    </span>
  )
}

const focus = "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"

function RepoRow({ repo, fresh, on, onPick }: { repo: Repo; fresh: boolean; on: boolean; onPick: () => void }) {
  return (
    <div className={cn("group relative flex rounded-md text-sm hover:bg-foreground/5", on && "bg-foreground/10 hover:bg-foreground/10", fresh && "motion-safe:animate-fresh")}>
      <button type="button" aria-pressed={on} onClick={onPick} className={cn("flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left", focus)}>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={cn("truncate", on && "font-medium")}>{short(repo.name)}</span>
            {repo.isPrivate && <LockIcon aria-label="Private" className="size-3 shrink-0 text-muted-foreground" />}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{repo.name.split("/")[0]}</span>
        </span>
        {repo.opened > 0 && <Change n={repo.opened} />}
        {repo.closed > 0 && <Change n={repo.closed} closed />}
        <span className="min-w-9 text-right font-semibold tabular-nums">{repo.open}</span>
      </button>
      <a
        href={`${repo.url}/issues`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${short(repo.name)} on GitHub`}
        title="Open on GitHub"
        className={cn("flex w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground max-md:hidden md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100", focus)}
      >
        <ExternalLinkIcon className="size-3.5" />
      </a>
    </div>
  )
}

type ItemProps = {
  issue: Issue
  time: string | null
  note?: string
  fresh: boolean
  layout: View["layout"]
  comments: boolean
  oneRepo: boolean
  on: boolean
  onOpen: () => void
}

function IssueItem({ issue, time, note, fresh, layout, comments, oneRepo, on, onOpen }: ItemProps) {
  const dot = <span className={cn("size-2 shrink-0 rounded-full", issue.state === "OPEN" ? "bg-open" : "bg-closed")} />
  const where = `${oneRepo ? "" : `${short(issue.repo)} `}#${issue.number}`
  const when = <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{ago(time)}</span>
  const comment = comments && layout !== "compact" ? issue.comment : null
  const count = !!issue.comments && (
    <span className="inline-flex items-center gap-1 tabular-nums">
      <MessageSquareIcon aria-label="Comments" className="size-3" />
      {issue.comments}
    </span>
  )
  const card = layout === "cards" || layout === "grid"

  return (
    <a
      href={`/${issue.repo}/${issue.number}`}
      title={layout === "compact" ? issue.title : undefined}
      onClick={(e) => {
        if (!isPlainClick(e)) return
        e.preventDefault()
        onOpen()
      }}
      className={cn(
        "text-sm",
        focus,
        card
          ? "flex min-w-0 flex-col gap-2 rounded-lg bg-muted/50 p-3 hover:bg-muted lg:bg-background lg:hover:bg-background/60 dark:lg:bg-muted/40 dark:lg:hover:bg-muted/80"
          : "flex items-center gap-3 rounded-md px-3 hover:bg-foreground/5",
        layout === "list" && "min-h-11 items-start py-2",
        layout === "compact" && "min-h-11 md:min-h-8",
        on && "bg-foreground/10 hover:bg-foreground/10 lg:bg-foreground/10 dark:lg:bg-foreground/10",
        fresh && "motion-safe:animate-fresh",
      )}
    >
      {layout === "compact" && (
        <>
          {dot}
          <span className="min-w-0 flex-1 truncate">{issue.title}</span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{where}</span>
          <span className="w-7 shrink-0 text-right">{when}</span>
        </>
      )}
      {layout === "list" && (
        <>
          <span className="mt-1.5 flex">{dot}</span>
          <span className="min-w-0 flex-1 wrap-anywhere">
            {issue.title}
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {where}
              {note && ` · ${note}`}
              {count}
            </span>
            {comment && <span className="mt-1 line-clamp-2 text-xs text-muted-foreground">{comment.text}</span>}
          </span>
          {when}
        </>
      )}
      {card && (
        <>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            {dot}
            <span className="min-w-0 flex-1 truncate">{where}</span>
            {count}
            {when}
          </span>
          <span className={cn("wrap-anywhere", layout === "grid" && "line-clamp-3")}>{issue.title}</span>
          <Tags labels={issue.labels} max={layout === "grid" ? 2 : 4} />
          {comment && (
            <span className={cn("text-xs text-muted-foreground", layout === "grid" ? "line-clamp-4" : "line-clamp-3")}>
              <span className="font-medium text-foreground">
                {comment.by} {ago(comment.at)}
              </span>{" "}
              {comment.text}
            </span>
          )}
        </>
      )}
    </a>
  )
}

const LISTS = {
  list: "",
  cards: "flex flex-col gap-2 p-1",
  grid: "grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2 p-1 lg:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]",
  compact: "",
}
function Column({ title, count, total = count, active, onMore, className, children }: { title: string; count: number; total?: number; active: boolean; onMore?: () => void; className?: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className={cn("min-h-0 flex-col lg:flex lg:overflow-hidden lg:rounded-xl lg:bg-muted/50 dark:lg:bg-card", active ? "flex" : "hidden")}
    >
      <h2 className="hidden shrink-0 px-4 pt-4 pb-2 text-sm font-medium lg:block">{title}</h2>
      <div className="min-h-0 flex-1 p-1 lg:overflow-y-auto">
        {count ? <div className={className}>{children}</div> : <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches the filters.</p>}
        {total > count && (
          <Button variant="ghost" className="mt-1 h-11 w-full text-muted-foreground" onClick={onMore}>
            Show more
          </Button>
        )}
      </div>
    </section>
  )
}

function Choices<T extends string>({ title, options, value, onPick }: { title: string; options: [T, string][]; value: T; onPick: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={title}>
      <p className="pb-1 text-xs font-medium text-muted-foreground">{title}</p>
      {options.map(([id, text]) => (
        <Button key={id} role="radio" aria-checked={id === value} variant="ghost" className="h-11 w-full justify-between px-2 font-normal" onClick={() => onPick(id)}>
          <span className="truncate">{text}</span>
          {id === value && <CheckIcon />}
        </Button>
      ))}
    </div>
  )
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"))
  return (
    <Button
      variant="secondary"
      size="icon"
      className="max-md:size-11"
      aria-label={dark ? "Use light mode" : "Use dark mode"}
      onClick={() => {
        document.documentElement.classList.toggle("dark", !dark)
        localStorage.setItem("issues-theme", dark ? "light" : "dark")
        setDark(!dark)
      }}
    >
      {dark ? <SunIcon /> : <MoonIcon />}
    </Button>
  )
}

function PhoneLink({ url }: { url: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary" className="max-md:hidden">
          <SmartphoneIcon />
          Phone
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Open on your phone</DialogTitle>
          <DialogDescription>Scan once to see your private repos there too.</DialogDescription>
        </DialogHeader>
        <div className="mx-auto rounded-lg bg-white p-4">
          <QRCodeSVG value={url} size={208} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default function App() {
  const { state, fresh, status, phone } = useIssues()
  const [view, setView] = useState(loadView)
  const [{ page, target, from }, setRoute] = useState(firstRoute)
  const [shown, setShown] = useState(SHOWN)
  const search = useRef<HTMLInputElement>(null)
  const closing = useRef(false)
  const set = (change: Partial<View>) => setView((v) => ({ ...v, ...change }))

  useEffect(() => localStorage.setItem("issues-view", JSON.stringify(view)), [view])
  useEffect(() => {
    const back = () => {
      closing.current = false
      setRoute(routeNow())
    }
    addEventListener("popstate", back)
    return () => removeEventListener("popstate", back)
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest("input, [role=dialog]")) return
      e.preventDefault()
      search.current?.focus()
    }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [])

  function go(next: Page) {
    if (next === page) return
    history.pushState(null, "", PAGES[next])
    setRoute({ page: next, target: null, from })
  }
  function openIssue(to: Target, list = from, step = false) {
    const depth = history.state?.depth ?? 0
    history[step ? "replaceState" : "pushState"]({ page, from: list, depth: step ? depth : depth + 1 }, "", `/${to.repo}/${to.number}`)
    setRoute({ page, target: { repo: to.repo, number: to.number }, from: list })
  }
  function closeIssue() {
    if (closing.current) return
    closing.current = true
    history.go(-(history.state?.depth ?? 1))
  }

  const sum = (key: "open" | "opened" | "closed") => state?.repos.reduce((n, r) => n + r[key], 0) ?? 0
  const total = sum("open")
  useEffect(() => {
    document.title = target ? `${short(target.repo)} #${target.number}` : state ? `${total} open issues` : "Issues"
  }, [state, total, target])

  const names = useMemo(() => (state?.repos ?? []).map((r) => r.name).sort((a, b) => short(a).localeCompare(short(b))), [state])
  const known = useMemo(() => new Set(names), [names])
  const repoOptions: [string, string][] = [["all", "All repos"], ...names.map((n): [string, string] => [n, short(n)])]
  // A saved repo that is gone from the list must not hide everything.
  const repo = names.includes(view.repo) ? view.repo : "all"
  const filters = [repo !== "all", view.kind !== "all", view.sort !== "open", !view.hasOpen, view.today].filter(Boolean).length

  function lists(data: State) {
    const q = view.q.trim().toLowerCase()
    const midnight = new Date().setHours(0, 0, 0, 0)
    const has = (...parts: string[]) => !q || parts.join(" ").toLowerCase().includes(q)
    const picked = new Set(
      data.repos
        .filter((r) => (!view.hasOpen || r.open) && (!view.today || Date.parse(r.updatedAt) >= midnight))
        .map((r) => r.name),
    )
    const match = (i: Issue) => picked.has(i.repo) && has(i.repo, i.title, `#${i.number}`, i.comment?.text ?? "", ...(i.labels ?? []).map((l) => l.name))
    const inRepo = (i: Issue) => repo === "all" || i.repo === repo
    const updates = data.updates.filter((i) => match(i) && (view.kind === "all" || i.what === view.kind || i.state === view.kind))
    const closed = data.closed.filter(match)
    // A search also keeps the repos that hold a matching issue.
    const holds = new Set(q ? [...updates, ...closed].map((i) => i.repo) : [])
    const { sort } = view
    const repos = data.repos
      .filter((r) => picked.has(r.name) && (has(r.name) || holds.has(r.name)))
      .sort(
        (a, b) =>
          (sort === "name" ? 0 : sort === "updatedAt" ? b.updatedAt.localeCompare(a.updatedAt) : b[sort] - a[sort]) ||
          short(a.name).localeCompare(short(b.name)),
      )
    return { repos, updates: updates.filter(inRepo), closed: closed.filter(inRepo) }
  }
  const found = state && lists(state)
  const around = target && found ? found[from] : []
  const at = around.findIndex((i) => i.repo === target?.repo && i.number === target.number)
  const isOpen = (i: Issue) => i.repo === target?.repo && i.number === target.number

  function pickRepo(name: string) {
    setShown(SHOWN)
    // With one list on screen, a picked repo leads to its issues.
    if (matchMedia("(min-width: 1024px)").matches) return set({ repo: name === repo ? "all" : name })
    set({ repo: name })
    go("updates")
  }

  const look = { layout: view.layout, comments: view.comments, oneRepo: repo !== "all" }
  const switches = (
    <>
      <Label className="flex items-center gap-2 font-normal max-md:min-h-11 max-md:justify-between max-md:px-2">
        <span className="md:order-1">Has open issues</span>
        <Switch checked={view.hasOpen} onCheckedChange={(hasOpen) => set({ hasOpen })} />
      </Label>
      <Label className="flex items-center gap-2 font-normal max-md:min-h-11 max-md:justify-between max-md:px-2">
        <span className="md:order-1">Changed today</span>
        <Switch checked={view.today} onCheckedChange={(today) => set({ today })} />
      </Label>
      <Label className="flex items-center gap-2 font-normal max-md:min-h-11 max-md:justify-between max-md:px-2">
        <span className="md:order-1">Latest comment</span>
        <Switch checked={view.comments} disabled={view.layout === "compact"} onCheckedChange={(comments) => set({ comments })} />
      </Label>
    </>
  )

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1600px] flex-col gap-4 p-4 lg:h-dvh lg:p-6">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="flex items-baseline gap-2">
          <span className="text-3xl font-semibold tracking-tight tabular-nums">{state ? total : "–"}</span>
          <span className="text-sm">open</span>
        </h1>
        {state && (
          <span className="flex items-baseline gap-1.5">
            <Change n={sum("opened")} />
            <Change n={sum("closed")} closed />
            <span className="text-xs text-muted-foreground">today</span>
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          <Badge variant="secondary" role="status" className={cn("gap-1.5 font-normal", status.bad && "text-destructive")}>
            <span className={cn("size-1.5 rounded-full", status.bad ? "bg-destructive" : status.text === "Live" ? "bg-open" : "bg-muted-foreground")} />
            {status.text}
          </Badge>
          {phone && <PhoneLink url={phone} />}
          <ThemeToggle />
        </span>
      </header>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="relative min-w-0 flex-1 md:max-w-xs md:basis-52">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input ref={search} type="search" aria-label="Search repos and issues" placeholder="Search" className="pl-9 max-md:h-11" value={view.q} onChange={(e) => set({ q: e.target.value })} />
        </div>

        <Drawer>
          <DrawerTrigger asChild>
            <Button variant="secondary" className="h-11 md:hidden">
              <SlidersHorizontalIcon />
              Filter
              {filters > 0 && <Badge className="px-1.5 tabular-nums">{filters}</Badge>}
            </Button>
          </DrawerTrigger>
          <DrawerContent aria-describedby={undefined}>
            <DrawerHeader className="flex-row items-center justify-between py-2">
              <DrawerTitle>Filter and sort</DrawerTitle>
              <Button variant="ghost" className="h-11" disabled={!filters} onClick={() => set({ ...DEFAULTS, q: view.q, layout: view.layout, comments: view.comments })}>
                Reset
              </Button>
            </DrawerHeader>
            <div className="max-h-[50dvh] space-y-4 overflow-y-auto overscroll-contain px-4 pb-8">
              <Choices title="View" options={Object.entries(LAYOUTS) as [View["layout"], string][]} value={view.layout} onPick={(layout) => set({ layout })} />
              <div>{switches}</div>
              <Choices title="Sort repos" options={Object.entries(SORTS) as [View["sort"], string][]} value={view.sort} onPick={(sort) => set({ sort })} />
              <Choices title="Updates" options={Object.entries(KINDS) as [View["kind"], string][]} value={view.kind} onPick={(kind) => set({ kind })} />
              <Choices title="Repo" options={repoOptions} value={repo} onPick={(r) => set({ repo: r })} />
            </div>
          </DrawerContent>
        </Drawer>

        {repo !== "all" && (
          <Button variant="secondary" className="h-11 max-w-full md:hidden" aria-label={`Show all repos instead of ${short(repo)}`} onClick={() => set({ repo: "all" })}>
            <span className="truncate">{short(repo)}</span>
            <XIcon />
          </Button>
        )}

        <div className="hidden flex-1 flex-wrap items-center gap-x-4 gap-y-3 md:flex">
          <div className="flex flex-wrap gap-2">
            <Select value={repo} onValueChange={(r) => set({ repo: r })}>
              <SelectTrigger aria-label="Repo" className="max-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {repoOptions.map(([id, text]) => (
                  <SelectItem key={id} value={id}>
                    {text}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
            <Select value={view.sort} onValueChange={(sort) => set({ sort: sort as View["sort"] })}>
              <SelectTrigger aria-label="Sort repos">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(SORTS).map(([id, text]) => (
                  <SelectItem key={id} value={id}>
                    {text}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {switches}
          {(filters > 0 || view.q) && (
            <Button variant="ghost" onClick={() => set({ ...DEFAULTS, layout: view.layout, comments: view.comments })}>
              Reset
            </Button>
          )}
          <ToggleGroup type="single" aria-label="View" className="ml-auto" value={view.layout} onValueChange={(layout) => layout && set({ layout: layout as View["layout"] })}>
            {(Object.keys(LAYOUTS) as View["layout"][]).map((id) => {
              const Icon = LAYOUT_ICONS[id]
              return (
                <ToggleGroupItem key={id} value={id} aria-label={LAYOUTS[id]} title={LAYOUTS[id]}>
                  <Icon />
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
        </div>
      </div>

      <Tabs
        value={page}
        className="lg:hidden"
        onValueChange={(p) => go(p as Page)}
      >
        <TabsList className="h-11 w-full">
          <TabsTrigger value="repos">Repos</TabsTrigger>
          <TabsTrigger value="updates">Updates</TabsTrigger>
          <TabsTrigger value="closed">Closed</TabsTrigger>
        </TabsList>
      </Tabs>

      <main className="min-h-0 flex-1 max-lg:-mx-2 lg:[&>div]:h-full lg:[&>div>div]:h-full">
        <Skeleton data={state} sample={sample} label="Loading issues">
          {(data) => {
            const { repos, updates, closed } = lists(data)
            return (
              <div className="grid lg:h-full lg:grid-rows-1 lg:grid-cols-[minmax(260px,1fr)_minmax(0,1.4fr)_minmax(0,1.4fr)] lg:gap-4">
                <Column title="Repos" count={repos.length} active={page === "repos"}>
                  {repos.map((r) => (
                    <RepoRow key={`${r.name} ${r.open}`} repo={r} fresh={fresh.has(`${r.name} ${r.open}`)} on={r.name === repo} onPick={() => pickRepo(r.name)} />
                  ))}
                </Column>
                <Column title="Latest updates" count={Math.min(shown, updates.length)} total={updates.length} active={page === "updates"} onMore={() => setShown(shown + SHOWN)} className={LISTS[view.layout]}>
                  {updates.slice(0, shown).map((i) => (
                    <IssueItem key={keyOf(i, i.updatedAt)} issue={i} time={i.updatedAt} note={i.what} fresh={fresh.has(keyOf(i, i.updatedAt))} on={from === "updates" && isOpen(i)} onOpen={() => openIssue(i, "updates")} {...look} />
                  ))}
                </Column>
                <Column title="Latest closes" count={Math.min(shown, closed.length)} total={closed.length} active={page === "closed"} onMore={() => setShown(shown + SHOWN)} className={LISTS[view.layout]}>
                  {closed.slice(0, shown).map((i) => (
                    <IssueItem key={keyOf(i, i.closedAt)} issue={i} time={i.closedAt} fresh={fresh.has(`closed ${keyOf(i, i.closedAt)}`)} on={from === "closed" && isOpen(i)} onOpen={() => openIssue(i, "closed")} {...look} />
                  ))}
                </Column>
              </div>
            )
          }}
        </Skeleton>
      </main>

      <IssuePanel
        target={target}
        issue={around[at] ?? state?.updates.find(isOpen) ?? state?.closed.find(isOpen)}
        repos={known}
        prev={at > 0 ? around[at - 1] : undefined}
        next={at >= 0 ? around[at + 1] : undefined}
        onStep={(to) => openIssue(to, from, true)}
        onOpen={(to) => openIssue(to)}
        onClose={closeIssue}
      />
    </div>
  )
}
