import { Columns3Icon, CopyIcon, LinkIcon, ListFilterIcon, LoaderCircleIcon, SearchIcon, SlidersHorizontalIcon, XIcon } from "lucide-react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { Skeleton } from "skullet/react"
import { Change, IssueItem, IssueMenu, keysIn, LIST_LOOK, linesOf, linksOf, RepoMenu, RepoPicker, RepoRow, Rows, toggled, usePicks } from "@/board"
import { CommandMenu } from "@/command-menu"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { BoardName, IssuePanel } from "@/issue-panel"
import { useInstall } from "@/lib/install"
import { type Issue, keyOf, pathOf, sameIssue, short, type State, type Target } from "@/lib/issues"
import { freshKey, useIssues } from "@/lib/source"
import { usePager } from "@/lib/pager"
import { usePull } from "@/lib/touch"
import { cn } from "@/lib/utils"
import { BOARD, type Board, DEFAULTS, issuesOf, KINDS, LAYOUT_ICONS, LAYOUTS, LISTS, type Lists, listsOf, loadBoard, loadView, MOD, repoOf, SORTS, titleOf, usePhone, useWide, type View } from "@/lib/view"
import { Panels } from "@/panels"
import { BoardForm, Boards, PhoneLink, Pick, Pop, SettingsMenu } from "@/parts"
import { Peek } from "@/peek"
import { Pictures } from "@/pictures"
import { Tips } from "@/tip"

const SHOWN = 80
const PAGES = { repos: "", updates: "/updates", closed: "/closed" }
type Page = keyof typeof PAGES
const pages = Object.keys(PAGES) as Page[]
// `from` is the panel behind the open issue. Its rows are the previous and the next issue.
type Route = { board: string; page: Page; target: Target | null; from: string }

const START = "issues-board"
const startBoard = () => localStorage.getItem(START) ?? import.meta.env.VITE_ACCOUNTS ?? ""
const pathFor = (board: string, page: Page) => (board ? `/${board}` : "") + PAGES[page] || "/"
// Some hosts write a + as %2B.
const addressNow = () => location.pathname.replace(/%2B/gi, "+")

// An open issue has its own address. The history entry remembers the list behind it and how far back that is.
function routeNow(): Route {
  // "/vercel/closed" is a list of an account, "/closed" one of this site.
  const list = /^\/(?:(?!(?:updates|closed)\/?$)([\w+-]+)\/?)?(updates|closed)?\/?$/.exec(addressNow())
  const found = /^\/([\w.-]+\/[\w.-]+)\/(\d+)$/.exec(location.pathname)
  const page: Page = list ? ((list[2] as Page) ?? "repos") : (history.state?.page ?? (found ? "updates" : "repos"))
  return {
    board: list ? (list[1] ?? "") : (history.state?.board ?? startBoard()),
    page,
    target: found && { repo: found[1], number: Number(found[2]) },
    from: history.state?.from ?? (page === "closed" ? "closed" : "updates"),
  }
}
function firstRoute(): Route {
  // The private link belongs to the site's own board.
  if (location.hash.startsWith("#key=")) localStorage.removeItem(START)
  const route = routeNow()
  const own = startBoard()
  if (addressNow() !== location.pathname) history.replaceState(history.state, "", addressNow())
  if (!route.board && own && !route.target) {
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

const someday = new Date().toISOString()
const sampleIssue = (i: number): Issue => ({ repo: `owner/repository-${i}`, number: 1000 + i, title: "A short line that says what the issue is about", url: `#${i}`, state: "OPEN", what: "opened", updatedAt: someday, closedAt: someday, comments: 2 })
const sample: State = {
  repos: Array.from({ length: 12 }, (_, i) => ({ name: `owner/repository-${i}`, url: `#r${i}`, isPrivate: false, open: 120, updatedAt: "", opened: 4, closed: 9 })),
  updates: Array.from({ length: 12 }, (_, i) => sampleIssue(i)),
  closed: Array.from({ length: 12 }, (_, i) => sampleIssue(i)),
}

const typing = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest("input, textarea, select, [contenteditable]")

export default function App() {
  const [{ board, page, target, from }, setRoute] = useState(firstRoute)
  const { state, fresh, clearFresh, status, error, phone, hasFeed, refresh } = useIssues(board)
  const [view, setView] = useState(loadView)
  const [layout, setLayout] = useState<Board>(loadBoard)
  const [shown, setShown] = useState(SHOWN)
  const [picked, setPicked] = useState<string[]>([])
  const [commands, setCommands] = useState(false)
  const [boards, setBoards] = useState(false)
  const [said, setSaid] = useState("")
  const search = useRef<HTMLInputElement>(null)
  const closing = useRef(false)
  const isPhone = usePhone()
  const wide = useWide()
  const install = useInstall()
  const set = (change: Partial<View>) => setView((v) => ({ ...v, ...change }))

  useEffect(() => localStorage.setItem("issues-view", JSON.stringify(view)), [view])
  useEffect(() => localStorage.setItem("issues-panels", JSON.stringify(layout)), [layout])
  useEffect(() => {
    const back = () => {
      closing.current = false
      setRoute(routeNow())
    }
    addEventListener("popstate", back)
    return () => removeEventListener("popstate", back)
  }, [])
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(() => setSaid(""), 1800)
    return () => clearTimeout(timer)
  }, [said])
  // Picks belong to the lists they were made in.
  useEffect(() => setPicked([]), [board, page, wide])

  function go(next: Page) {
    history.pushState(null, "", pathFor(board, next))
    setRoute({ board, page: next, target: null, from: next === "closed" ? "closed" : "updates" })
  }
  function openBoard(next: string) {
    if (next) localStorage.setItem(START, next)
    else localStorage.removeItem(START)
    if (next === board) return void refresh()
    history.pushState(null, "", pathFor(next, page))
    setRoute({ board: next, page, target: null, from })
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
      () => setSaid("Copied"),
      () => setSaid("This browser does not allow copying"),
    )

  const names = useMemo(() => (state?.repos ?? []).map((r) => r.name).sort((a, b) => short(a).localeCompare(short(b))), [state])
  const known = useMemo(() => new Set(names), [names])
  // A saved repo that is not on this board must not hide everything.
  const repos = useMemo(() => view.repos.filter((n) => known.has(n)), [view.repos, known])
  const lists = useMemo(() => state && listsOf(state, { ...view, repos }), [state, view, repos])
  const panels = state ? layout.panels.filter((p) => !repoOf(p) || known.has(repoOf(p)!)) : layout.panels
  const shownPanels = panels.length ? panels : BOARD.panels

  const sum = (key: "open" | "opened" | "closed") => state?.total?.[key] ?? state?.repos.reduce((n, r) => n + r[key], 0) ?? 0
  const total = sum("open")
  useEffect(() => {
    document.title = target ? `${short(target.repo)} #${target.number}` : state ? `${total} open issues` : "Issues"
  }, [state, total, target])

  const around = target && lists ? issuesOf(from, lists) : []
  const at = around.findIndex((i) => sameIssue(i, target))
  const everyIssue = useMemo(() => new Map([...(state?.closed ?? []), ...(state?.updates ?? [])].map((i) => [keyOf(i), i])), [state])
  const pickedIssues = picked.map((k) => everyIssue.get(k)).filter((i) => !!i)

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

  const setPanels = (next: string[]) => setLayout((l) => ({ ...l, panels: next }))
  const togglePanel = (id: string) => {
    const next = toggled(layout.panels, id)
    setPanels(next.length ? next : BOARD.panels)
  }
  const pin = (repos: string[]) => setPanels([...new Set([...layout.panels, ...repos.map((n) => `repo:${n}`)])])

  const filters = [repos.length > 0, view.kind !== DEFAULTS.kind, view.sort !== DEFAULTS.sort, !view.hasOpen, view.today].filter(Boolean).length
  const resetFilters = () => set({ ...DEFAULTS, layout: view.layout, comments: view.comments })

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (mod && key === "k" && !e.shiftKey && !e.altKey) {
      e.preventDefault()
      return setCommands((open) => !open)
    }
    if (e.defaultPrevented || typing(e) || document.querySelector("[role=dialog], [role=menu]")) return
    if (mod && key === "a") {
      const list = document.activeElement?.closest("[data-list]") ?? document.querySelector("[data-list]:hover")
      if (!list) return
      e.preventDefault()
      return list.getAttribute("data-list") === "repos" ? pickRepos(keysIn(list)) : setPicked(keysIn(list))
    }
    if (mod && key === "c" && pickedIssues.length && !getSelection()?.toString()) {
      e.preventDefault()
      return void copy(linesOf(pickedIssues))
    }
    if (mod || e.altKey) return
    if (key === "/") {
      e.preventDefault()
      search.current?.focus()
    }
    if (key === "escape") {
      if (picked.length) setPicked([])
      else if (repos.length) pickRepos([])
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e)
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [])

  const pager = usePager(pages, page, go, isPhone)
  const { pull, busy } = usePull(refresh, isPhone)

  // Changes twice a minute, which brings the times in the rows up to date.
  const now = Math.floor(Date.now() / 30_000)
  const isPicked = new Set(picked)

  function list(panel: string, found: Lists) {
    if (panel === "repos")
      return found.repos.length ? (
        <Rows
          kind="repos"
          panel={panel}
          picks={repoPicks}
          menu={(key) => <RepoMenu names={repos.length > 1 && repos.includes(key) ? repos : [key]} picked={repos} wide={wide} onPick={pickRepos} onPin={pin} onCopy={copy} />}
        >
          {found.repos.map((r) => (
            <RepoRow key={r.name} repo={r} fresh={fresh.get(`${r.name} ${r.open}`)} on={repos.includes(r.name)} now={now} />
          ))}
        </Rows>
      ) : (
        <Nothing />
      )
    const issues = issuesOf(panel, found)
    const closed = panel === "closed"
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
            return (
              <IssueMenu
                issues={isPicked.has(key) && pickedIssues.length > 1 ? [issue, ...pickedIssues.filter((i) => i !== issue)] : [issue]}
                isPicked={isPicked.has(key)}
                wide={wide}
                onOpen={(i) => openIssue(i, panel)}
                onToggle={(i) => setPicked(toggled(picked, keyOf(i)))}
                onOnly={(repo) => pickRepos([repo])}
                onPin={pin}
                onCopy={copy}
              />
            )
          }}
        >
          {issues.slice(0, shown).map((i) => (
            <IssueItem
              key={`${i.url} ${closed ? i.closedAt : i.updatedAt}`}
              issue={i}
              time={closed ? i.closedAt : i.updatedAt}
              note={closed ? undefined : i.what}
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
          <Button variant="ghost" className="mt-1 h-11 w-full text-muted-foreground" onClick={() => setShown(shown + SHOWN)}>
            Show more
          </Button>
        )}
      </>
    )
  }

  const switches = (
    <div>
      <Toggle text="Only repos with open issues" on={view.hasOpen} onChange={(hasOpen) => set({ hasOpen })} />
      <Toggle text="Only changed today" on={view.today} onChange={(today) => set({ today })} />
      <Toggle text="Latest comment" on={view.comments} disabled={view.layout === "compact"} onChange={(comments) => set({ comments })} />
    </div>
  )
  const foundIn = (data: State) => (data === state && lists ? lists : listsOf(data, DEFAULTS))
  // The form takes the place of the lists until there is something to show.
  const start = !state && (!hasFeed ? !board : !!error && !!board)

  return (
    <BoardName value={board}>
      <div className="mx-auto flex min-h-dvh max-w-[1800px] flex-col gap-3 px-[max(1rem,env(safe-area-inset-left))] pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] lg:h-dvh lg:gap-4 lg:px-6 lg:pt-6 lg:pb-6">
        {isPhone && (pull > 0 || busy) && (
          <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center pt-[env(safe-area-inset-top)]">
            <span className="mt-3 flex size-10 items-center justify-center rounded-full bg-popover shadow-md" style={busy ? undefined : { transform: `translateY(${pull * 28 - 28}px) rotate(${pull * 270}deg)`, opacity: pull }}>
              <LoaderCircleIcon className={cn("size-5", busy && "animate-spin")} />
            </span>
          </div>
        )}

        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex items-baseline gap-3">
            <h1 className="flex items-baseline gap-2">
              {start ? (
                <span className="text-3xl font-semibold tracking-tight">Issues</span>
              ) : (
                <>
                  <span className="text-3xl font-semibold tracking-tight tabular-nums">{state ? total : "–"}</span>
                  <span className="text-sm">open</span>
                </>
              )}
            </h1>
            {state && (
              <span className="flex items-baseline gap-1.5" data-tip={`${sum("opened")} opened today\n${sum("closed")} closed today`}>
                <Change n={sum("opened")} />
                <Change n={sum("closed")} closed />
                <span className="text-xs text-muted-foreground max-sm:hidden">today</span>
              </span>
            )}
          </div>

          <div className="flex min-w-0 items-center gap-2 max-md:order-last max-md:w-full md:max-w-sm md:flex-1">
            <div className="relative min-w-0 flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input ref={search} type="search" aria-label="Search repos and issues" placeholder="Search" className="pl-9 max-md:h-11" value={view.q} onChange={(e) => set({ q: e.target.value })} />
              {!view.q && (
                <button type="button" aria-label="Commands" data-tip="Commands" onClick={() => setCommands(true)} className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:hidden">
                  <Kbd className="bg-foreground/10">{MOD} K</Kbd>
                </button>
              )}
            </div>
            {isPhone && (
              <Pop
                title="Filter and view"
                action={
                  <Button variant="ghost" className="h-11" disabled={!filters} onClick={() => set({ ...DEFAULTS, q: view.q, layout: view.layout, comments: view.comments })}>
                    Reset
                  </Button>
                }
                trigger={
                  <Button variant="secondary" className="h-11">
                    <SlidersHorizontalIcon />
                    Filter
                    {filters > 0 && <Badge className="px-1.5 tabular-nums">{filters}</Badge>}
                  </Button>
                }
              >
                <Layouts value={view.layout} onPick={(layout) => set({ layout })} className="h-11 w-full [&>*]:flex-1" />
                {switches}
                <Pick title="Updates" options={KINDS} value={view.kind} onPick={(kind) => set({ kind })} />
                <Pick title="Sort repos" options={SORTS} value={view.sort} onPick={(sort) => set({ sort })} />
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Repos</p>
                  <RepoPicker names={names} picked={repos} onChange={pickRepos} className="-mx-3 w-[calc(100%+1.5rem)]" />
                </div>
              </Pop>
            )}
          </div>

          <div className="ml-auto flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              className={cn("min-w-0 gap-1.5 px-2 text-xs font-normal max-md:h-11", status.bad && "text-destructive hover:text-destructive")}
              data-tip={state?.note ? `Refresh\n${state.note}` : "Refresh"}
              onClick={refresh}
            >
              <span className={cn("size-1.5 shrink-0 rounded-full", status.bad ? "bg-destructive" : status.text === "Live" ? "bg-open" : "bg-muted-foreground")} />
              <span role="status" className="max-w-48 truncate max-sm:max-w-24">
                {status.text}
              </span>
            </Button>
            <Boards key={board} board={board} hasFeed={hasFeed} open={boards} onOpenChange={setBoards} onBoard={openBoard} />
            {phone && <PhoneLink url={phone} />}
            <SettingsMenu install={install} />
          </div>
        </header>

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
            {!isPhone && (
              <div className="flex items-center gap-2">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="secondary" className="max-w-52 min-w-0 font-normal" aria-label="Filter by repo">
                      <ListFilterIcon />
                      <span className="truncate">{repos.length === 0 ? "All repos" : repos.length === 1 ? short(repos[0]) : `${repos.length} repos`}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-80 p-1 pt-2">
                    <RepoPicker names={names} picked={repos} onChange={pickRepos} />
                  </PopoverContent>
                </Popover>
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
                <Pop
                  title="View options"
                  align="start"
                  className="w-80"
                  trigger={
                    <Button variant="secondary" className="font-normal">
                      <SlidersHorizontalIcon />
                      Options
                    </Button>
                  }
                >
                  {switches}
                  <Pick title="Sort repos" options={SORTS} value={view.sort} onPick={(sort) => set({ sort })} />
                </Pop>
                {(filters > 0 || view.q) && (
                  <Button variant="ghost" className="text-muted-foreground" onClick={resetFilters}>
                    Reset
                  </Button>
                )}
                <div className="ml-auto flex items-center gap-2">
                  {wide && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="secondary" className="font-normal">
                          <Columns3Icon />
                          Panels
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        {[...Object.keys(LISTS), ...layout.panels.filter(repoOf)].map((id) => (
                          <DropdownMenuCheckboxItem key={id} checked={layout.panels.includes(id)} onCheckedChange={() => togglePanel(id)} onSelect={(e) => e.preventDefault()}>
                            <span className="truncate">{titleOf(id)}</span>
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
                  <Layouts value={view.layout} onPick={(layout) => set({ layout })} />
                </div>
              </div>
            )}

            {!wide && (
              <div ref={pager.bar} className="sticky top-0 z-30 -mx-4 space-y-2 bg-background px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
                <Tabs value={page} onValueChange={(p) => pager.to(p as Page)}>
                  <TabsList className="relative h-11 w-full">
                    <span
                      ref={pager.mark}
                      aria-hidden
                      className="absolute inset-y-[3px] left-[3px] w-[calc((100%-6px)/3)] rounded-md bg-background shadow-sm transition-transform duration-[320ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none dark:bg-input/30"
                      style={pager.markStyle}
                    />
                    {pages.map((p) => (
                      <TabsTrigger key={p} value={p} className="capitalize data-[state=active]:bg-transparent group-data-[variant=default]/tabs-list:data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent">
                        {p}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
                {isPhone && repos.length > 0 && page !== "repos" && (
                  <Button variant="secondary" className="h-11 max-w-full" aria-label="Show all repos" onClick={() => pickRepos([])}>
                    <span className="truncate">{repos.length === 1 ? short(repos[0]) : `${repos.length} repos`}</span>
                    <XIcon />
                  </Button>
                )}
              </div>
            )}

            <Pictures>
              <main className={cn("min-h-0 flex-1", wide ? "overflow-clip [overflow-clip-margin:4px] [&>div]:h-full [&>div>div]:h-full [&_[skullet-ghost]]:h-full [&_[skullet-loading]]:h-full" : "-mx-4 touch-pan-y touch-pinch-zoom overflow-x-clip px-2")} {...pager.swipe}>
                {wide ? (
                  <Skeleton data={state} sample={sample} label="Loading issues">
                    {(data) => {
                      const found = foundIn(data)
                      return (
                        <Panels board={layout} panels={shownPanels} onBoard={setLayout} countOf={(panel) => (panel === "repos" ? found.repos.length : issuesOf(panel, found).length)}>
                          {(panel) => list(panel, found)}
                        </Panels>
                      )
                    }}
                  </Skeleton>
                ) : (
                  <div ref={pager.track} className="relative">
                    {pager.panes.map((pane) => (
                      <div key={pane.page} {...pane.props}>
                        <Skeleton data={state} sample={sample} label="Loading issues">
                          {(data) => list(pane.page, foundIn(data))}
                        </Skeleton>
                      </div>
                    ))}
                  </div>
                )}
              </main>
              <Peek find={(key) => everyIssue.get(key)} repos={known} onOpen={(to) => openIssue(to)} />
            </Pictures>
          </>
        )}

        {(pickedIssues.length > 0 || said) && (
          <div className="pointer-events-none fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex justify-center">
            <div className="pointer-events-auto flex items-center gap-1 rounded-xl bg-popover p-1.5 pl-4 text-sm shadow-lg ring-1 ring-foreground/5" role="status">
              {said ? (
                <span className="py-1.5 pr-3 max-md:py-2.5">{said}</span>
              ) : (
                <>
                  <span className="mr-2 whitespace-nowrap tabular-nums">{pickedIssues.length} selected</span>
                  <Button variant="ghost" className="max-md:h-11" onClick={() => copy(linksOf(pickedIssues))}>
                    <LinkIcon />
                    Links
                  </Button>
                  <Button variant="ghost" className="max-md:h-11" onClick={() => copy(linesOf(pickedIssues))} data-tip="Copy titles and links" data-keys={`${MOD} C`}>
                    <CopyIcon />
                    List
                  </Button>
                  <Button variant="ghost" size="icon" className="max-md:size-11" aria-label="Clear selection" data-tip="Clear" data-keys="Esc" onClick={() => setPicked([])}>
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
          panels={layout.panels}
          set={set}
          onIssue={(to) => openIssue(to)}
          onRepo={(name) => {
            pickRepos([name])
            if (!wide) pager.to("updates")
          }}
          onPanel={togglePanel}
          onResetPanels={() => setLayout(BOARD)}
          onResetFilters={resetFilters}
          onBoards={() => setBoards(true)}
          onClearFresh={() => clearFresh()}
        />
        <IssuePanel
          target={target}
          issue={around[at] ?? (target ? everyIssue.get(keyOf(target)) : undefined)}
          repos={known}
          prev={at > 0 ? around[at - 1] : undefined}
          next={at >= 0 ? around[at + 1] : undefined}
          onStep={(to) => openIssue(to, from, true)}
          onOpen={(to) => openIssue(to)}
          onClose={closeIssue}
        />
        <Tips />
      </div>
    </BoardName>
  )
}

const Nothing = () => <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches the filters.</p>

function Toggle({ text, on, disabled, onChange }: { text: ReactNode; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <Label className="flex min-h-9 items-center justify-between gap-3 font-normal max-md:min-h-11">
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
