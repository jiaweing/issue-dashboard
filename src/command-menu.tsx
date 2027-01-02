import { ArrowDownWideNarrowIcon, ChartColumnIcon, CircleCheckIcon, CircleDotIcon, Columns3Icon, FilterIcon, FilterXIcon, HashIcon, KeyboardIcon, ListFilterIcon, MessageSquareIcon, PaintBucketIcon, PlayIcon, PlusIcon, RotateCcwIcon, SearchIcon, ShapesIcon, SignalIcon, SunMoonIcon, TagIcon, UserPlusIcon, UsersIcon } from "lucide-react"
import { type ReactNode, useState } from "react"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerTitle, useDrawerScroll } from "@/components/ui/drawer"
import { openWindow, reopenIssues, useActions } from "@/lib/actions"
import { type Issue, keyOf, short, type State, type Target } from "@/lib/issues"
import { type KeyId, KEYS, textOfKey } from "@/lib/keys"
import { setSettings, THEMES, useSettings } from "@/lib/settings"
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
  const has = (...parts: (string | undefined)[]) => {
    const text = parts.join(" ").toLowerCase()
    return words.every((w) => text.includes(w))
  }

  const { repos: writable } = useActions()
  const canChange = about.length > 0 && about.every((i) => writable.has(i.repo))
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
    ...(writable.size ? [{ id: "new", key: "create" as const, text: "New issue", icon: <PlusIcon />, run: onNew }] : []),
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
  for (const name of writable.keys()) {
    const text = `Actions of ${short(name)}`
    if (words.length ? has(text) : view.repos.includes(name)) actions.push({ id: `runs ${name}`, text, icon: <PlayIcon />, run: () => openWindow({ what: "runs", repo: name }) })
  }

  const seen = new Set<string>()
  const issues = words.length
    ? [...(data?.updates ?? []), ...(data?.closed ?? [])].filter((i: Issue) => {
        const key = keyOf(i)
        if (seen.has(key) || !has(i.repo, `#${i.number}`, i.title, i.by, ...(i.labels ?? []).map((l) => l.name))) return false
        seen.add(key)
        return true
      })
    : (data?.updates.slice(0, 5) ?? [])
  const repos = (data?.repos ?? []).filter((r) => has(r.name)).slice(0, words.length ? 8 : 5)
  const shownActions = actions.filter((a) => has(a.text, a.words, a.key && KEYS[a.key].words))

  // A typed number opens that issue, also when it is not in the lists. Other words name the repo.
  const number = Number(words.map((w) => /^#?(\d+)$/.exec(w)?.[1]).find(Boolean) ?? 0)
  const others = words.filter((w) => !/^#?\d+$/.test(w))
  const direct =
    number > 0
      ? (data?.repos ?? [])
          .filter((r) => (others.length ? others.every((w) => r.name.toLowerCase().includes(w)) : view.repos.includes(r.name)))
          .filter((r) => !seen.has(`${r.name}#${number}`))
          .slice(0, 4)
      : []

  const run = (action: () => void) => () => {
    close()
    action()
  }
  // Words that only a command has are for the command.
  const isCommand = !issues.length && !direct.length && !repos.length && shownActions.length > 0
  const filter = words.length > 0 && (
    <CommandGroup>
      <CommandItem value="filter" onSelect={run(() => set({ q: q.trim() }))} className="max-md:min-h-11">
        <SearchIcon />
        <span className="truncate">Show only “{q.trim()}” on the page</span>
      </CommandItem>
    </CommandGroup>
  )
  return (
    <Command shouldFilter={false} className="bg-transparent">
      <CommandInput placeholder="Search issues, repos and commands" aria-label="Search issues, repos and commands" className="h-12" value={q} onValueChange={setQ} />
      <CommandList onScroll={scroll.onScroll} className={cn(scroll.className, "mt-2 max-h-[min(26rem,60vh)] pb-2 max-md:max-h-none")}>
        <CommandEmpty>Nothing found.</CommandEmpty>
        {!direct.length && !isCommand && filter}
        {(issues.length > 0 || direct.length > 0) && (
          <CommandGroup heading={words.length ? "Issues" : "Latest updates"}>
            {issues.slice(0, 12).map((i) => (
              <CommandItem key={keyOf(i)} value={keyOf(i)} onSelect={run(() => onIssue(i))} className="max-md:min-h-11">
                <Belongs issue={i} size={20} />
                <span className="min-w-0 flex-1 truncate">{i.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {short(i.repo)} #{i.number}
                </span>
              </CommandItem>
            ))}
            {direct.map((r) => (
              <CommandItem key={r.name} value={`open ${r.name}`} onSelect={run(() => onIssue({ repo: r.name, number }))} className="max-md:min-h-11">
                <HashIcon />
                Open {short(r.name)} #{number}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {direct.length > 0 && filter}
        {repos.length > 0 && (
          <CommandGroup heading="Repos">
            {repos.map((r) => (
              <CommandItem key={r.name} value={r.name} onSelect={run(() => onRepo(r.name))} className="max-md:min-h-11">
                <Owner repo={r.name} size={20} />
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{r.open} open</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {shownActions.length > 0 && (
          <CommandGroup heading="Commands">
            {shownActions.map((a) => (
              <CommandItem key={a.id} value={`do ${a.id}`} onSelect={run(a.run)} className="max-md:min-h-11">
                {a.icon}
                {a.text}
                {a.on && <CommandShortcut className="tracking-normal">On</CommandShortcut>}
                {a.key && !phone && <CommandShortcut className="tracking-normal">{textOfKey(a.key)}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {isCommand && filter}
      </CommandList>
    </Command>
  )
}
