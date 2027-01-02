import { ArrowDownWideNarrowIcon, ChartColumnIcon, CircleCheckIcon, CircleDotIcon, Columns3Icon, FilterIcon, FilterXIcon, HashIcon, HistoryIcon, KeyboardIcon, ListFilterIcon, MessageSquareIcon, PaintBucketIcon, PlayIcon, PlusIcon, RotateCcwIcon, SearchIcon, ShapesIcon, SignalIcon, SunMoonIcon, TagIcon, UserPlusIcon, UsersIcon } from "lucide-react"
import { Fragment, type ReactNode, useMemo, useState } from "react"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerTitle, useDrawerScroll } from "@/components/ui/drawer"
import { ForgetButton, Marked, PickerSection, sectionsOf } from "@/components/ui/picker-list"
import { openWindow, reopenIssues, useActions } from "@/lib/actions"
import { find, type Mark, TYPO } from "@/lib/find"
import { type Issue, keyOf, ownerOf, short, type State, type Target } from "@/lib/issues"
import { type KeyId, keyHint, KEYS, textOfKey } from "@/lib/keys"
import { memory, useRemembered } from "@/lib/memory"
import { setSettings, THEMES, useSettings } from "@/lib/settings"
import { isStroke } from "@/lib/shortcuts"
import { KINDS, LAYOUT_ICONS, LAYOUTS, LISTS, type RepoSort, SORTS, usePhone, useWide, type View } from "@/lib/view"
import { cn } from "@/lib/utils"
import { Belongs, Owner } from "@/tip"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  data: State | null
  view: View
  sort: RepoSort
  onSort: (sort: RepoSort) => void
  panels: string[]
  set: (change: Partial<View>) => void
  onIssue: (t: Target) => void
  onRepo: (name: string) => void
  onPanel: (id: string) => void
  onResetPanels: () => void
  onResetFilters: () => void
  onBoards: () => void
  onClearFresh: () => void
  // The page that is not on screen, if there is one.
  other: "Lists" | "Stats" | null
  onOther: () => void
  // The selected issues, or else the open one.
  about: Issue[]
  onNew: () => void
  onKeys: () => void
}
// `key` brings its shortcut and the other words it is found by.
type Action = { id: string; text: string; icon: ReactNode; on?: boolean; key?: KeyId; words?: string; run: () => void }

export function CommandMenu({ open, onOpenChange, ...rest }: Props) {
  const phone = usePhone()
  const body = <Body {...rest} close={() => onOpenChange(false)} />
  return phone ? (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent aria-describedby={undefined} className="pb-0">
        <DrawerTitle className="sr-only">Commands</DrawerTitle>
        {body}
      </DrawerContent>
    </Drawer>
  ) : (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} showCloseButton={false} className="top-[12vh] translate-y-0 gap-0 overflow-hidden bg-popover p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">Commands</DialogTitle>
        {body}
      </DialogContent>
    </Dialog>
  )
}

function Body({ data, view, sort, onSort, panels, set, onIssue, onRepo, onPanel, onResetPanels, onResetFilters, onBoards, onClearFresh, other, onOther, about, onNew, onKeys, close }: Omit<Props, "open" | "onOpenChange"> & { close: () => void }) {
  const wide = useWide()
  const phone = usePhone()
  const settings = useSettings()
  const scroll = useDrawerScroll()
  const [q, setQ] = useState("")
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const isFound = (text: string) => find([text], q, (name) => ({ name })).length > 0

  const { repos: writable, guest } = useActions()
  const canChange = about.length > 0 && (guest || about.every((i) => writable.has(i.repo)))
  const which = about.length === 1 ? `#${about[0].number}` : `${about.length} issues`
  const isOpen = about.some((i) => i.state === "OPEN")
  const actions: Action[] = [
    ...(canChange
      ? [
          isOpen
            ? { id: "close", key: "state" as const, text: `Close ${which}`, icon: <CircleCheckIcon />, run: () => openWindow({ what: "close", issues: about }) }
            : { id: "reopen", key: "state" as const, text: `Reopen ${which}`, icon: <CircleDotIcon />, run: () => void reopenIssues(about) },
          { id: "labels", key: "labels" as const, text: `Labels of ${which}`, icon: <TagIcon />, run: () => openWindow({ what: "labels", issues: about }) },
          { id: "priority", key: "priority" as const, text: `Priority of ${which}`, icon: <SignalIcon />, run: () => openWindow({ what: "labels", issues: about, only: "priority" }) },
          { id: "type", key: "type" as const, text: `Type of ${which}`, icon: <ShapesIcon />, run: () => openWindow({ what: "labels", issues: about, only: "type" }) },
          { id: "people", key: "assign" as const, text: `Assign ${which}`, icon: <UserPlusIcon />, run: () => openWindow({ what: "people", issues: about }) },
        ]
      : []),
    ...(guest || writable.size ? [{ id: "new", key: "create" as const, text: "New issue", icon: <PlusIcon />, run: onNew }] : []),
    ...(other ? [{ id: "other", key: other === "Stats" ? ("toStats" as const) : ("toRepos" as const), text: `Go to ${other.toLowerCase()}`, icon: other === "Stats" ? <ChartColumnIcon /> : <Columns3Icon />, run: onOther }] : []),
    ...(Object.keys(LAYOUTS) as View["layout"][]).map((id) => {
      const Icon = LAYOUT_ICONS[id]
      return { id, words: "layout", text: `View as ${LAYOUTS[id].toLowerCase()}`, icon: <Icon />, on: view.layout === id, run: () => set({ layout: id }) }
    }),
    { id: "comments", words: "replies answers", text: view.comments ? "Hide latest comments" : "Show latest comments", icon: <MessageSquareIcon />, run: () => set({ comments: !view.comments }) },
    { id: "open", text: view.hasOpen ? "Show repos without open issues" : "Only repos with open issues", icon: <ListFilterIcon />, run: () => set({ hasOpen: !view.hasOpen }) },
    { id: "today", text: view.today ? "Show changes from every day" : "Only changed today", icon: <ListFilterIcon />, run: () => set({ today: !view.today }) },
    { id: "boards", words: "board organization user login", text: "Switch account", icon: <UsersIcon />, run: onBoards },
    { id: "fresh", words: "colour new mark read", text: "Clear highlights", icon: <PaintBucketIcon />, run: onClearFresh },
    { id: "keys", key: "help", text: "Keyboard shortcuts", icon: <KeyboardIcon />, run: onKeys },
    { id: "filters", words: "clear remove everything", text: "Reset all filters", icon: <FilterXIcon />, run: onResetFilters },
    ...(wide
      ? [
          ...Object.entries(LISTS).map(([id, text]) => ({ id: `panel ${id}`, text: `${panels.includes(id) ? "Close" : "Add"} panel: ${text}`, icon: <Columns3Icon />, run: () => onPanel(id) })),
          { id: "panels", text: "Reset panels", icon: <RotateCcwIcon />, run: onResetPanels },
        ]
      : []),
    ...(Object.keys(SORTS) as RepoSort[]).map((id) => ({ id: `sort ${id}`, words: "order", text: `Sort repos: ${SORTS[id]}`, icon: <ArrowDownWideNarrowIcon />, on: sort === id, run: () => onSort(id) })),
    ...(Object.keys(KINDS) as View["kind"][]).map((id) => ({ id: `kind ${id}`, text: KINDS[id], icon: <FilterIcon />, on: view.kind === id, run: () => set({ kind: id }) })),
    ...(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((id) => ({ id: `theme ${id}`, words: "colour mode appearance look", text: `Theme: ${THEMES[id]}`, icon: <SunMoonIcon />, on: settings.theme === id, run: () => setSettings({ theme: id }) })),
  ]

  // One for every repo would fill the list, so they show up for the filtered repos and for what is typed.
  for (const name of guest ? (data?.repos ?? []).map((r) => r.name) : writable.keys()) {
    const text = `Actions of ${short(name)}`
    if (words.length ? isFound(text) : view.repos.includes(name)) actions.push({ id: `runs ${name}`, text, icon: <PlayIcon />, run: () => openWindow({ what: "runs", repo: name }) })
  }

  const opened = useRemembered("issue")
  const searched = useRemembered("search")
  const usedRepos = useRemembered("repo")
  const everyIssue = useMemo(() => new Map([...(data?.updates ?? []), ...(data?.closed ?? []), ...(data?.updates ?? [])].map((i) => [keyOf(i), i])), [data])

  const byUse = (recent: string[]) => (a: string, b: string) => (recent.indexOf(a) + 1 || Infinity) - (recent.indexOf(b) + 1 || Infinity) || 0
  // A typed number opens that issue, also when it is not in the lists. Other words name the repo.
  const number = Number(words.map((w) => /^#?(\d+)$/.exec(w)?.[1]).find(Boolean) ?? 0)
  const others = words.filter((w) => !/^#?\d+$/.test(w))
  const direct =
    number > 0
      ? (data?.repos ?? [])
          .filter((r) => (others.length ? others.every((w) => r.name.toLowerCase().includes(w)) : view.repos.includes(r.name)))
          .filter((r) => !everyIssue.has(`${r.name}#${number}`))
          .slice(0, 4)
      : []
  const issues = words.length
    ? find([...everyIssue.values()], q, (i) => ({ name: i.title, more: [`#${i.number}`, String(i.number), i.repo, i.by ?? "", ...(i.labels ?? []).map((l) => l.name)] }), (a, b) => byUse(opened.recent)(keyOf(a), keyOf(b)))
        .sort((a, b) => Number(b.one.number === number) - Number(a.one.number === number))
        .slice(0, 12)
    : []
  const repos = sectionsOf({ all: data?.repos ?? [], text: q, idOf: (r) => r.name, wordsOf: (r) => ({ name: short(r.name), more: [r.name, ownerOf(r.name)] }), recent: usedRepos.recent, pinned: usedRepos.pinned, tie: (a, b) => b.open - a.open })
    .flatMap((s) => s.rows)
    .slice(0, words.length ? 8 : 5)
  const shownActions = find(actions, q, (a) => ({ name: a.text, more: [a.words ?? "", (a.key && KEYS[a.key].words) ?? ""] }))

  // What was typed is only worth keeping when it led somewhere.
  const run = (action: () => void) => () => {
    if (q.trim().length > 1) memory.add("search", { id: q.trim() })
    close()
    action()
  }
  // The title may have changed since, and one that is in no list any more has the one from when it was opened.
  const titleOf = (key: string) => everyIssue.get(key)?.title ?? memory.listOf("issue").recent.find((k) => k.id === key)?.text ?? key
  const targetOf = (key: string): Target => ({ repo: key.slice(0, key.lastIndexOf("#")), number: Number(key.slice(key.lastIndexOf("#") + 1)) })
  const issueRow = (key: string, marks: Mark[] = [], isRecent = false) => {
    const issue = everyIssue.get(key)
    const { repo, number } = targetOf(key)
    return (
      <CommandItem key={key} value={key} data-forget={isRecent ? "issue" : undefined} data-name={key} onSelect={run(() => onIssue(issue ?? { repo, number }))} className="max-md:min-h-11">
        {issue ? <Belongs issue={issue} size={20} /> : <Owner repo={repo} size={20} />}
        <span className="min-w-0 flex-1 truncate">
          <Marked text={titleOf(key)} marks={marks} />
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {short(repo)} #{number}
        </span>
        {isRecent && <ForgetButton name={titleOf(key)} {...keyHint("forget")} onClick={() => memory.remove("issue", key)} />}
      </CommandItem>
    )
  }

  const recentIssues = opened.recent.filter((key) => !data || data.repos.some((r) => key.startsWith(`${r.name}#`))).slice(0, 5)
  const latest = (data?.updates ?? []).filter((i) => !recentIssues.includes(keyOf(i))).slice(0, 5)
  const sections: { id: string; at: number; rows: ReactNode }[] = [
    {
      id: "issues",
      at: direct.length || issues[0]?.one.number === number ? -1 : (issues[0]?.at ?? Infinity),
      rows: (issues.length > 0 || direct.length > 0) && (
        <CommandGroup heading="Issues">
          {issues.map(({ one, marks }) => issueRow(keyOf(one), marks))}
          {direct.map((r) => (
            <CommandItem key={r.name} value={`open ${r.name}`} onSelect={run(() => onIssue({ repo: r.name, number }))} className="max-md:min-h-11">
              <HashIcon />
              Open {short(r.name)} #{number}
            </CommandItem>
          ))}
        </CommandGroup>
      ),
    },
    {
      id: "repos",
      at: repos[0]?.at ?? Infinity,
      rows: repos.length > 0 && (
        <CommandGroup heading="Repos">
          {repos.map(({ one: r, marks }) => (
            <CommandItem
              key={r.name}
              value={r.name}
              onSelect={run(() => {
                memory.add("repo", { id: r.name })
                onRepo(r.name)
              })}
              className="max-md:min-h-11"
            >
              <Owner repo={r.name} size={20} />
              <span className="min-w-0 flex-1 truncate">
                <span className="text-muted-foreground">{ownerOf(r.name)}/</span>
                <Marked text={short(r.name)} marks={marks} />
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">{r.open} open</span>
            </CommandItem>
          ))}
        </CommandGroup>
      ),
    },
    {
      id: "commands",
      at: shownActions[0]?.at ?? Infinity,
      rows: shownActions.length > 0 && (
        <CommandGroup heading="Commands">
          {shownActions.map(({ one: a, marks }) => (
            <CommandItem key={a.id} value={`do ${a.id}`} onSelect={run(a.run)} className="max-md:min-h-11">
              {a.icon}
              <span className="min-w-0 truncate">
                <Marked text={a.text} marks={marks} />
              </span>
              {a.on && <CommandShortcut className="tracking-normal">On</CommandShortcut>}
              {a.key && !phone && <CommandShortcut className="tracking-normal">{textOfKey(a.key)}</CommandShortcut>}
            </CommandItem>
          ))}
        </CommandGroup>
      ),
    },
  ]
  // The best hit is the first row, whatever it is. A word with a mistake only counts when nothing has it right.
  const isSure = sections.some((s) => s.at < TYPO)
  const ranked = words.length ? sections.filter((s) => s.rows && (!isSure || s.at < TYPO)).sort((a, b) => a.at - b.at) : sections
  const [best, ...more] = ranked
  return (
    <Command
      shouldFilter={false}
      className="bg-transparent"
      onKeyDownCapture={(e) => {
        const active = e.currentTarget.querySelector<HTMLElement>("[data-forget][data-selected=true]")?.dataset
        if (!active || q || !isStroke(e.nativeEvent, KEYS.forget.keys[0])) return
        e.preventDefault()
        memory.remove(active.forget!, active.name!)
      }}
    >
      <CommandInput placeholder="Search issues, repos and commands" aria-label="Search issues, repos and commands" className="h-12" value={q} onValueChange={setQ} />
      <CommandList onScroll={scroll.onScroll} className={cn(scroll.className, "mt-2 max-h-[min(26rem,60vh)] pb-2 max-md:max-h-none")}>
        <CommandEmpty>Nothing found.</CommandEmpty>
        {!words.length && recentIssues.length > 0 && (
          <PickerSection heading="Recently opened" onClear={() => memory.clear("issue")}>
            {recentIssues.map((key) => issueRow(key, [], true))}
          </PickerSection>
        )}
        {!words.length && searched.recent.length > 0 && (
          <PickerSection heading="Recent searches" onClear={() => memory.clear("search")}>
            {searched.recent.slice(0, 5).map((text) => (
              <CommandItem key={text} value={`search ${text}`} data-forget="search" data-name={text} onSelect={() => setQ(text)} className="max-md:min-h-11">
                <HistoryIcon />
                <span className="min-w-0 flex-1 truncate">{text}</span>
                <ForgetButton name={text} {...keyHint("forget")} onClick={() => memory.remove("search", text)} />
              </CommandItem>
            ))}
          </PickerSection>
        )}
        {!words.length && latest.length > 0 && <CommandGroup heading="Latest updates">{latest.map((i) => issueRow(keyOf(i)))}</CommandGroup>}
        {best && <Fragment key={best.id}>{best.rows}</Fragment>}
        {words.length > 0 && (
          <CommandGroup>
            <CommandItem value="filter" onSelect={run(() => set({ q: q.trim() }))} className="max-md:min-h-11">
              <SearchIcon />
              <span className="truncate">Show only “{q.trim()}” on the page</span>
            </CommandItem>
          </CommandGroup>
        )}
        {more.map((s) => (
          <Fragment key={s.id}>{s.rows}</Fragment>
        ))}
      </CommandList>
    </Command>
  )
}
