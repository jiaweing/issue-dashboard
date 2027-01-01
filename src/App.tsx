import { CheckIcon, LockIcon, MoonIcon, SearchIcon, SlidersHorizontalIcon, SmartphoneIcon, SunIcon } from "lucide-react"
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
import { cn } from "@/lib/utils"

type Repo = { name: string; url: string; isPrivate: boolean; open: number; updatedAt: string; opened: number; closed: number }
type Issue = {
  repo: string
  number: number
  title: string
  url: string
  state: "OPEN" | "CLOSED"
  what: "opened" | "closed" | "updated"
  updatedAt: string
  closedAt: string | null
}
type State = { repos: Repo[]; updates: Issue[]; closed: Issue[] }
type Answer = { at: string | null; error: string | null; v: string; phone?: string; state?: State }

const REFRESH_MS = 10_000
const SHOWN = 80

const SORTS = { open: "Most open", updatedAt: "Latest activity", opened: "Most opened today", closed: "Most closed today", name: "Name" }
const KINDS = { all: "All updates", opened: "Only opened", OPEN: "Only still open", closed: "Only closed" }
const DEFAULTS = {
  q: "",
  repo: "all",
  kind: "all" as keyof typeof KINDS,
  sort: "open" as keyof typeof SORTS,
  hasOpen: true,
  today: false,
}
type View = typeof DEFAULTS

const PAGES = { repos: "/", updates: "/updates", closed: "/closed" }
type Page = keyof typeof PAGES
const pageNow = () => (Object.keys(PAGES) as Page[]).find((p) => PAGES[p] === location.pathname) ?? "repos"

const sample: State = {
  repos: Array.from({ length: 12 }, (_, i) => ({ name: `owner/repository-${i}`, url: `#r${i}`, isPrivate: false, open: 120, updatedAt: "", opened: 4, closed: 9 })),
  updates: Array.from({ length: 12 }, (_, i) => ({ repo: "owner/repository", number: 1000 + i, title: "A short line that says what the issue is about", url: `#u${i}`, state: "OPEN", what: "opened", updatedAt: new Date().toISOString(), closedAt: null })),
  closed: Array.from({ length: 12 }, (_, i) => ({ repo: "owner/repository", number: 1000 + i, title: "A short line that says what the issue is about", url: `#c${i}`, state: "CLOSED", what: "closed", updatedAt: new Date().toISOString(), closedAt: new Date().toISOString() })),
}

function ago(iso: string | null) {
  const s = Math.max(0, (Date.now() - Date.parse(iso ?? "")) / 1000)
  if (s < 60) return "now"
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}
const short = (name: string) => name.split("/")[1] ?? name
const keyOf = (i: Issue, time: string | null) => `${i.url} ${time}`

function loadView(): View {
  try {
    const view = { ...DEFAULTS, ...JSON.parse(localStorage.getItem("issues-view") ?? "{}") }
    if (!(view.kind in KINDS)) view.kind = DEFAULTS.kind
    if (!(view.sort in SORTS)) view.sort = DEFAULTS.sort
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
      history.replaceState(null, "", location.pathname)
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

function Row({ href, fresh, children }: { href: string; fresh: boolean; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm outline-none hover:bg-foreground/5 focus-visible:ring-[3px] focus-visible:ring-ring/50",
        fresh && "motion-safe:animate-fresh",
      )}
    >
      {children}
    </a>
  )
}

function IssueRow({ issue, time, note, fresh }: { issue: Issue; time: string | null; note?: string; fresh: boolean }) {
  return (
    <Row href={issue.url} fresh={fresh}>
      <span className={cn("mt-1.5 size-2 shrink-0 self-start rounded-full", issue.state === "OPEN" ? "bg-open" : "bg-closed")} />
      <span className="min-w-0 flex-1 wrap-anywhere">
        {issue.title}
        <span className="block text-xs text-muted-foreground">
          {short(issue.repo)} #{issue.number}
          {note && ` · ${note}`}
        </span>
      </span>
      <span className="self-start pt-0.5 text-xs text-muted-foreground tabular-nums">{ago(time)}</span>
    </Row>
  )
}

function Column({ title, count, active, children }: { title: string; count: number; active: boolean; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className={cn("min-h-0 flex-col lg:flex lg:overflow-hidden lg:rounded-xl lg:bg-muted/50 dark:lg:bg-card", active ? "flex" : "hidden")}
    >
      <h2 className="hidden shrink-0 px-4 pt-4 pb-2 text-sm font-medium lg:block">{title}</h2>
      <div className="min-h-0 flex-1 p-1 lg:overflow-y-auto">
        {count ? children : <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches the filters.</p>}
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
  const [page, setPage] = useState<Page>(pageNow)
  const set = (change: Partial<View>) => setView((v) => ({ ...v, ...change }))

  useEffect(() => localStorage.setItem("issues-view", JSON.stringify(view)), [view])
  useEffect(() => {
    const back = () => setPage(pageNow())
    addEventListener("popstate", back)
    return () => removeEventListener("popstate", back)
  }, [])

  const sum = (key: "open" | "opened" | "closed") => state?.repos.reduce((n, r) => n + r[key], 0) ?? 0
  const total = sum("open")
  useEffect(() => {
    document.title = state ? `${total} open issues` : "Issues"
  }, [state, total])

  const names = useMemo(() => (state?.repos ?? []).map((r) => r.name).sort((a, b) => short(a).localeCompare(short(b))), [state])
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
        .filter((r) => (repo === "all" || r.name === repo) && (!view.hasOpen || r.open) && (!view.today || Date.parse(r.updatedAt) >= midnight))
        .map((r) => r.name),
    )
    const { sort } = view
    const repos = data.repos
      .filter((r) => picked.has(r.name) && has(r.name))
      .sort(
        (a, b) =>
          (sort === "name" ? 0 : sort === "updatedAt" ? b.updatedAt.localeCompare(a.updatedAt) : b[sort] - a[sort]) ||
          short(a.name).localeCompare(short(b.name)),
      )
    const match = (i: Issue) => picked.has(i.repo) && has(i.repo, i.title, `#${i.number}`)
    return {
      repos,
      updates: data.updates.filter((i) => match(i) && (view.kind === "all" || i.what === view.kind || i.state === view.kind)).slice(0, SHOWN),
      closed: data.closed.filter(match).slice(0, SHOWN),
    }
  }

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
          <Input type="search" aria-label="Search repos and issues" placeholder="Search" className="pl-9 max-md:h-11" value={view.q} onChange={(e) => set({ q: e.target.value })} />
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
              <Button variant="ghost" className="h-11" disabled={!filters} onClick={() => set({ ...DEFAULTS, q: view.q })}>
                Reset
              </Button>
            </DrawerHeader>
            <div className="max-h-[50dvh] space-y-4 overflow-y-auto overscroll-contain px-4 pb-8">
              <div>{switches}</div>
              <Choices title="Sort repos" options={Object.entries(SORTS) as [View["sort"], string][]} value={view.sort} onPick={(sort) => set({ sort })} />
              <Choices title="Updates" options={Object.entries(KINDS) as [View["kind"], string][]} value={view.kind} onPick={(kind) => set({ kind })} />
              <Choices title="Repo" options={repoOptions} value={repo} onPick={(r) => set({ repo: r })} />
            </div>
          </DrawerContent>
        </Drawer>

        <div className="hidden flex-wrap items-center gap-x-4 gap-y-3 md:flex">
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
            <Button variant="ghost" onClick={() => setView(DEFAULTS)}>
              Reset
            </Button>
          )}
        </div>
      </div>

      <Tabs
        value={page}
        className="lg:hidden"
        onValueChange={(p) => {
          history.pushState(null, "", PAGES[p as Page])
          setPage(p as Page)
        }}
      >
        <TabsList className="h-11 w-full">
          <TabsTrigger value="repos">Repos</TabsTrigger>
          <TabsTrigger value="updates">Updates</TabsTrigger>
          <TabsTrigger value="closed">Closed</TabsTrigger>
        </TabsList>
      </Tabs>

      <main className="min-h-0 flex-1 max-lg:-mx-2">
        <Skeleton data={state} sample={sample} label="Loading issues">
          {(data) => {
            const { repos, updates, closed } = lists(data)
            return (
              <div className="grid lg:h-[calc(100dvh-10.5rem)] lg:grid-cols-[minmax(260px,1fr)_minmax(0,1.4fr)_minmax(0,1.4fr)] lg:gap-4">
                <Column title="Repos" count={repos.length} active={page === "repos"}>
                  {repos.map((r) => (
                    <Row key={`${r.name} ${r.open}`} href={`${r.url}/issues`} fresh={fresh.has(`${r.name} ${r.open}`)}>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate">{short(r.name)}</span>
                          {r.isPrivate && <LockIcon aria-label="Private" className="size-3 shrink-0 text-muted-foreground" />}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">{r.name.split("/")[0]}</span>
                      </span>
                      {r.opened > 0 && <Change n={r.opened} />}
                      {r.closed > 0 && <Change n={r.closed} closed />}
                      <span className="min-w-9 text-right font-semibold tabular-nums">{r.open}</span>
                    </Row>
                  ))}
                </Column>
                <Column title="Latest updates" count={updates.length} active={page === "updates"}>
                  {updates.map((i) => (
                    <IssueRow key={keyOf(i, i.updatedAt)} issue={i} time={i.updatedAt} note={i.what} fresh={fresh.has(keyOf(i, i.updatedAt))} />
                  ))}
                </Column>
                <Column title="Latest closes" count={closed.length} active={page === "closed"}>
                  {closed.map((i) => (
                    <IssueRow key={keyOf(i, i.closedAt)} issue={i} time={i.closedAt} fresh={fresh.has(`closed ${keyOf(i, i.closedAt)}`)} />
                  ))}
                </Column>
              </div>
            )
          }}
        </Skeleton>
      </main>
    </div>
  )
}
