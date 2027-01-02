import { BanIcon, CheckIcon, CircleCheckIcon, CircleDotIcon, CircleSlashIcon, Columns3Icon, CopyIcon, CopyXIcon, ExternalLinkIcon, FilterIcon, FilterXIcon, HashIcon, LinkIcon, LockIcon, MessageSquareIcon, PanelRightOpenIcon, PencilIcon, PlayIcon, PlusIcon, SquareArrowOutUpRightIcon, SquareCheckIcon, TagIcon, TypeIcon, UserPlusIcon } from "lucide-react"
import { createContext, type KeyboardEvent, type MouseEvent, memo, type ReactNode, use, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "@/components/ui/context-menu"
import { Drawer, DrawerBody, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { ForgetButton, Marked, PickerSection, PinButton, RowButton, sectionsOf } from "@/components/ui/picker-list"
import { Editable, startEditing } from "@/editable"
import { Tags } from "@/issue-panel"
import { askLogin, closeIssues, openWindow, type Reason, reopenIssues, setTitle, useActions, useMayWrite } from "@/lib/actions"
import { countLink } from "@/lib/count"
import { ago, type Issue, isPlainClick, keyOf, ownerOf, pathOf, type Repo, short } from "@/lib/issues"
import { type KeyId, keyHint, KEYS, textOfKey } from "@/lib/keys"
import { memory, useRemembered } from "@/lib/memory"
import { useSettings } from "@/lib/settings"
import { isStroke } from "@/lib/shortcuts"
import { startMarquee } from "@/lib/marquee"
import { useHold } from "@/lib/touch"
import { cn } from "@/lib/utils"
import { ALT, MOD, usePhone, type View } from "@/lib/view"
import { Avatar, Belongs, OpenCounts, Owner } from "@/tip"

const focus = "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"

export function Change({ n, closed }: { n: number; closed?: boolean }) {
  return (
    <span className={cn("text-xs tabular-nums", n ? (closed ? "text-closed" : "text-open") : "text-muted-foreground")}>
      {closed ? "−" : "+"}
      {n}
    </span>
  )
}

// The colour behind a row that just changed. `at` is when it changed, so a row that is drawn later does not start again.
function Fresh({ at }: { at: number }) {
  const { stay, tint } = useSettings()
  const [delay] = useState(() => `${Math.min(0, at - Date.now())}ms`)
  if (tint === "off") return null
  return <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] fresh" style={stay === "0" ? { animation: "none" } : { animationDelay: delay }} />
}

export const RepoRow = memo(function RepoRow({ repo, fresh, on, isClosed }: { repo: Repo; fresh: number | undefined; on: boolean; isClosed: boolean; now: number }) {
  return (
    <button
      type="button"
      data-key={repo.name}
      aria-pressed={on}
      className={cn(
        "relative isolate flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left text-sm select-none hover:bg-foreground/5 data-menu:bg-foreground/10",
        focus,
        on && "bg-foreground/10 hover:bg-foreground/10",
      )}
    >
      {fresh && <Fresh key={fresh} at={fresh} />}
      <Owner repo={repo.name} size={24} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className={cn("truncate", on && "font-medium")}>{short(repo.name)}</span>
          {repo.isPrivate && <LockIcon aria-label="Private" className="size-3 shrink-0 text-muted-foreground" />}
        </span>
        <span className="block truncate text-xs text-muted-foreground">{ownerOf(repo.name)}</span>
      </span>
      <span
        className="flex shrink-0 items-center gap-3"
        data-tip={`${repo.open} ${isClosed ? "closed" : "open"}\n${repo.opened} opened today\n${repo.closed} closed today${repo.updatedAt ? `\nLast change ${ago(repo.updatedAt)} ago` : ""}`}
      >
        {repo.opened > 0 && <Change n={repo.opened} />}
        {repo.closed > 0 && <Change n={repo.closed} closed />}
        <span className="min-w-9 text-right font-semibold tabular-nums">{repo.open}</span>
      </span>
    </button>
  )
})

export const LIST_LOOK = {
  list: "",
  cards: "flex flex-col gap-2 p-1",
  grid: "grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2 p-1 lg:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]",
  compact: "",
}

type ItemProps = {
  issue: Issue
  time: string | null
  note?: string
  fresh: number | undefined
  layout: View["layout"]
  comments: boolean
  oneRepo: boolean
  on: boolean
  picked: boolean
  // Changes twice a minute, so the times stay right.
  now: number
}

// One click opens the issue, a double click renames it.
function IssueTitle({ issue, className }: { issue: Issue; className?: string }) {
  return <Editable start="double" label="Title" className={className} value={issue.title} canEdit={useMayWrite(issue.repo)} onSave={(title) => setTitle(issue, title)} />
}

export const IssueItem = memo(function IssueItem({ issue, time, note, fresh, layout, comments, oneRepo, on, picked }: ItemProps) {
  const key = keyOf(issue)
  const size = layout === "compact" ? 20 : 24
  const face = picked ? (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" style={{ width: size, height: size }}>
      <CheckIcon aria-label="Selected" className="size-3.5" />
    </span>
  ) : (
    <Belongs issue={issue} size={size} />
  )
  const where = `${oneRepo ? "" : `${short(issue.repo)} `}#${issue.number}`
  const when = (
    <span data-time={time ?? undefined} className="shrink-0 text-xs text-muted-foreground tabular-nums">
      {ago(time)}
    </span>
  )
  const comment = comments && layout !== "compact" ? issue.comment : null
  const count = !!issue.comments && (
    <span className="inline-flex items-center gap-1 tabular-nums" data-peek={comment ? undefined : key}>
      <MessageSquareIcon aria-label="Comments" className="size-3" />
      {issue.comments}
    </span>
  )
  const card = layout === "cards" || layout === "grid"

  return (
    <a
      href={pathOf(issue)}
      data-key={key}
      data-peek={layout === "compact" ? key : undefined}
      draggable={false}
      aria-current={on || undefined}
      className={cn(
        "relative isolate text-sm select-none data-menu:bg-foreground/10!",
        focus,
        card
          ? "flex min-w-0 flex-col gap-2 rounded-lg bg-muted/50 p-3 hover:bg-muted lg:bg-background lg:hover:bg-background/60 dark:lg:bg-muted/40 dark:lg:hover:bg-muted/80"
          : "flex items-center gap-3 rounded-md px-3 hover:bg-foreground/5",
        layout === "list" && "min-h-11 items-start py-2",
        layout === "compact" && "min-h-11 md:min-h-8",
        (on || picked) && "bg-foreground/10 hover:bg-foreground/10 lg:bg-foreground/10 lg:hover:bg-foreground/10 dark:lg:bg-foreground/10 dark:lg:hover:bg-foreground/10",
      )}
    >
      {fresh && <Fresh key={fresh} at={fresh} />}
      {layout === "compact" && (
        <>
          {face}
          <IssueTitle issue={issue} className="min-w-0 flex-1 truncate" />
          <span className="max-w-32 shrink-0 truncate text-xs text-muted-foreground tabular-nums">{where}</span>
          <span className="w-7 shrink-0 text-right">{when}</span>
        </>
      )}
      {layout === "list" && (
        <>
          {face}
          <span className="min-w-0 flex-1 wrap-anywhere">
            <IssueTitle issue={issue} className="block" />
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {where}
              {note && ` · ${note}`}
              {count}
            </span>
            {comment && (
              <span data-peek={key} className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                <Avatar login={comment.by} path={comment.avatar} size={14} className="mr-1 inline-block align-[-3px]" />
                <span className="font-medium text-foreground">{comment.by}</span> {comment.text}
              </span>
            )}
          </span>
          {when}
        </>
      )}
      {card && (
        <>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            {face}
            <span className="min-w-0 flex-1 truncate">{where}</span>
            {count}
            {when}
          </span>
          <IssueTitle issue={issue} className={cn("wrap-anywhere", layout === "grid" && "line-clamp-3")} />
          <Tags labels={issue.labels} max={layout === "grid" ? 2 : 4} />
          {comment && (
            <span data-peek={key} className="space-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Avatar login={comment.by} path={comment.avatar} size={16} />
                <span className="truncate font-medium text-foreground">{comment.by}</span>
                <span className="shrink-0 tabular-nums">{ago(comment.at)}</span>
              </span>
              <span className={cn("wrap-anywhere", layout === "grid" ? "line-clamp-4" : "line-clamp-3")}>{comment.text}</span>
            </span>
          )}
        </>
      )}
    </a>
  )
})

const rowOf = (e: { target: EventTarget }) => (e.target as Element).closest<HTMLElement>("[data-key]")
export const keysIn = (list: Element) => [...new Set([...list.querySelectorAll<HTMLElement>("[data-key]")].map((r) => r.dataset.key!))]
export const toggled = (list: string[], key: string) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key])
function between(keys: string[], a: string, b: string) {
  const [from, to] = [keys.indexOf(a), keys.indexOf(b)].sort((x, y) => x - y)
  return from < 0 ? [b] : keys.slice(from, to + 1)
}

// Picking rows works as in a file manager: Ctrl or ⌘ adds one, Shift takes a range, arrows move.
export function usePicks(picked: string[], setPicked: (keys: string[]) => void, press: (key: string, list: string) => void) {
  const anchor = useRef("")
  const range = (list: Element, key: string, add: boolean) => {
    // After a drag or Ctrl A, the range goes on from the first picked row.
    const from = picked.length && !picked.includes(anchor.current) ? picked[0] : anchor.current
    const keys = between(keysIn(list), from || key, key)
    setPicked(add ? [...new Set([...picked, ...keys])] : keys)
  }
  const on = {
    // Without this, Shift and a click mark the text between the rows.
    onMouseDown(e: MouseEvent<HTMLElement>) {
      if (!e.shiftKey) return
      e.preventDefault()
      rowOf(e)?.focus()
    },
    onClick(e: MouseEvent<HTMLElement>) {
      const row = rowOf(e)
      if (!row) return
      const key = row.dataset.key!
      const mod = e.ctrlKey || e.metaKey
      if (e.shiftKey) range(e.currentTarget, key, mod)
      else {
        anchor.current = key
        if (mod) setPicked(toggled(picked, key))
        else if (isPlainClick(e)) press(key, e.currentTarget.dataset.panel!)
        else return
      }
      e.preventDefault()
    },
    onKeyDown(e: KeyboardEvent<HTMLElement>) {
      const row = rowOf(e)
      if (!row || e.altKey) return
      const key = row.dataset.key!
      const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-key]")]
      const at = rows.indexOf(row)
      const across = Math.max(1, rows.findIndex((r) => r.offsetTop !== rows[0].offsetTop))
      const steps: Record<string, number> = { ArrowDown: across, ArrowUp: -across, ArrowRight: across > 1 ? 1 : 0, ArrowLeft: across > 1 ? -1 : 0, Home: -at, End: rows.length - 1 - at }
      const next = steps[e.key] ? rows[at + steps[e.key]] : undefined
      if (!next) return
      e.preventDefault()
      next.focus()
      if (!e.shiftKey) return
      anchor.current ||= key
      range(e.currentTarget, next.dataset.key!, false)
    },
  }
  return {
    on,
    pick(row: HTMLElement) {
      anchor.current = row.dataset.key!
      setPicked(toggled(picked, anchor.current))
    },
    pickTo: (row: HTMLElement) => range(row.closest("[data-list]")!, row.dataset.key!, true),
  }
}

type RowsProps = {
  kind: "repos" | "issues"
  panel: string
  picks: ReturnType<typeof usePicks>
  menu: (key: string) => ReactNode
  className?: string
  children: ReactNode
}

// The same menu is a context menu with a mouse and a drawer on phones. There, an item closes the drawer.
export const InDrawer = createContext<(() => void) | null>(null)
export function Item({ onSelect, children }: { onSelect: () => void; children: ReactNode }) {
  const close = use(InDrawer)
  if (!close) return <ContextMenuItem onSelect={onSelect}>{children}</ContextMenuItem>
  return (
    <Button
      variant="ghost"
      className="h-11 w-full justify-start gap-3 px-3 font-normal [&_svg]:text-muted-foreground"
      onClick={() => {
        close()
        onSelect()
      }}
    >
      {children}
    </Button>
  )
}
export const Gap = () => (use(InDrawer) ? <div className="h-2" /> : <ContextMenuSeparator />)
const Keys = ({ children }: { children: ReactNode }) => (use(InDrawer) ? null : <ContextMenuShortcut>{children}</ContextMenuShortcut>)
const Hint = ({ id }: { id: KeyId }) => <Keys>{textOfKey(id)}</Keys>

// The rows of one panel, with the menu that they share. It opens with a right click, or by holding a row.
export function Rows({ kind, panel, picks, menu, className, children }: RowsProps) {
  const phone = usePhone()
  const [key, setKey] = useState("")
  const [held, setHeld] = useState(false)
  const marked = useRef<HTMLElement>(null)
  const mark = (row: HTMLElement | null) => {
    marked.current?.removeAttribute("data-menu")
    row?.setAttribute("data-menu", "")
    marked.current = row
  }
  const hold = useHold((target) => {
    const row = rowOf({ target })
    if (!row) return
    setKey(row.dataset.key!)
    mark(row)
    setHeld(true)
  }, phone)
  useEffect(() => {
    if (!held && phone) mark(null)
  }, [held, phone])
  return (
    <>
      <ContextMenu onOpenChange={(open) => !open && mark(null)}>
        <ContextMenuTrigger
          asChild
          disabled={phone}
          onContextMenu={(e) => {
            const row = rowOf(e)
            if (!row || phone) return e.preventDefault()
            setKey(row.dataset.key!)
            mark(row)
          }}
        >
          <div data-list={kind} data-panel={panel} className={cn("[-webkit-touch-callout:none] [&_[data-key]]:scroll-my-2 max-lg:[&_[data-key]]:scroll-mt-24", className)} {...picks.on} {...hold}>
            {children}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-60">{key && menu(key)}</ContextMenuContent>
      </ContextMenu>
      {phone && (
        <Drawer open={held} onOpenChange={setHeld} expand={false}>
          <DrawerContent aria-describedby={undefined}>
            <DrawerTitle className="truncate px-5 pb-2 text-sm text-muted-foreground">{key}</DrawerTitle>
            <DrawerBody className="px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <InDrawer value={() => setHeld(false)}>{key && menu(key)}</InDrawer>
            </DrawerBody>
          </DrawerContent>
        </Drawer>
      )}
    </>
  )
}
export const visit = (url: string) => {
  countLink(url)
  window.open(url, "_blank", "noopener")
}

// `children` are the rules that can be made here, see rule-menu.tsx.
type RepoMenuProps = { names: string[]; picked: string[]; wide: boolean; onPick: (names: string[]) => void; onPin: (names: string[]) => void; onCopy: (text: string) => void; children?: ReactNode }

export function RepoMenu({ names, picked, wide, onPick, onPin, onCopy, children }: RepoMenuProps) {
  const { repos, guest } = useActions()
  const all = names.every((n) => picked.includes(n))
  const one = names.length === 1 ? names[0] : null
  return (
    <>
      <Item onSelect={() => onPick(names)}>
        <FilterIcon />
        {one ? "Show only this repo" : `Show only these ${names.length} repos`}
      </Item>
      <Item onSelect={() => onPick(all ? picked.filter((n) => !names.includes(n)) : [...new Set([...picked, ...names])])}>
        {all ? <FilterXIcon /> : <PlusIcon />}
        {all ? "Remove from filter" : "Add to filter"}
        {one && <Keys>{MOD} click</Keys>}
      </Item>
      {wide && (
        <Item onSelect={() => onPin(names)}>
          <Columns3Icon />
          Open as {one ? "panel" : "panels"}
        </Item>
      )}
      {children}
      <Gap />
      {one && (
        <>
          <Item onSelect={() => visit(`https://github.com/${one}/issues`)}>
            <ExternalLinkIcon />
            Open on GitHub
          </Item>
          <Item onSelect={() => (guest || repos.has(one) ? openWindow({ what: "create", repo: one }) : visit(`https://github.com/${one}/issues/new`))}>
            <PlusIcon />
            New issue
          </Item>
          {(guest || repos.has(one)) && (
            <Item onSelect={() => openWindow({ what: "runs", repo: one })}>
              <PlayIcon />
              Actions
            </Item>
          )}
        </>
      )}
      <Item onSelect={() => onCopy(names.join("\n"))}>
        <CopyIcon />
        Copy {one ? "name" : "names"}
      </Item>
    </>
  )
}

export const linksOf = (issues: Issue[]) => issues.map((i) => i.url).join("\n")
export const linesOf = (issues: Issue[]) => issues.map((i) => `${keyOf(i)} ${i.title}\n${i.url}`).join("\n")

// Only for issues that may be changed from here. Who is not logged in sees what there is, and is asked to log in.
function Changes({ issues, onClosed, onRename }: { issues: Issue[]; onClosed: () => void; onRename?: () => void }) {
  const { repos, guest } = useActions()
  if (!guest && !issues.every((i) => repos.has(i.repo))) return null
  const open = issues.filter((i) => i.state === "OPEN")
  const close = (reason: Reason) => {
    if (askLogin()) return
    closeIssues(open, reason)
    onClosed()
  }
  return (
    <>
      <Gap />
      {open.length > 0 && (
        <>
          <Item onSelect={() => close("completed")}>
            <CircleCheckIcon />
            Close as completed
          </Item>
          <Item onSelect={() => close("not_planned")}>
            <CircleSlashIcon />
            Close as not planned
          </Item>
          {open.every((i) => i.repo === open[0].repo) && (
            <Item onSelect={() => openWindow({ what: "close", issues: open, then: onClosed })}>
              <CopyXIcon />
              Close as duplicate
            </Item>
          )}
        </>
      )}
      {open.length < issues.length && (
        <Item onSelect={() => reopenIssues(issues)}>
          <CircleDotIcon />
          Reopen
        </Item>
      )}
      {onRename && (
        <Item onSelect={() => askLogin() || onRename()}>
          <PencilIcon />
          Rename
          <Hint id="rename" />
        </Item>
      )}
      <Item onSelect={() => openWindow({ what: "labels", issues })}>
        <TagIcon />
        Labels
        <Hint id="labels" />
      </Item>
      <Item onSelect={() => openWindow({ what: "people", issues })}>
        <UserPlusIcon />
        Assign
        <Hint id="assign" />
      </Item>
    </>
  )
}

type IssueMenuProps = {
  issues: Issue[]
  isPicked: boolean
  wide: boolean
  onOpen: (i: Issue) => void
  onToggle: (i: Issue) => void
  onOnly: (repo: string) => void
  onPin: (repos: string[]) => void
  onCopy: (text: string) => void
  onClosed: () => void
  children?: ReactNode
}

export function IssueMenu({ issues, isPicked, wide, onOpen, onToggle, onOnly, onPin, onCopy, onClosed, children }: IssueMenuProps) {
  const [issue] = issues
  if (issues.length > 1)
    return (
      <>
        <Item onSelect={() => onCopy(linksOf(issues))}>
          <LinkIcon />
          Copy {issues.length} links
        </Item>
        <Item onSelect={() => onCopy(linesOf(issues))}>
          <CopyIcon />
          Copy as list
          <Hint id="copy" />
        </Item>
        <Item onSelect={() => onToggle(issue)}>
          <SquareCheckIcon />
          Unselect this one
        </Item>
        {children}
        <Changes issues={issues} onClosed={onClosed} />
      </>
    )
  if (!issue) return null
  return (
    <>
      <Item onSelect={() => onOpen(issue)}>
        <PanelRightOpenIcon />
        Open
        <Hint id="open" />
      </Item>
      <Item onSelect={() => visit(pathOf(issue))}>
        <SquareArrowOutUpRightIcon />
        Open in new tab
      </Item>
      <Item onSelect={() => visit(issue.url)}>
        <ExternalLinkIcon />
        Open on GitHub
        <Hint id="github" />
      </Item>
      <Changes issues={issues} onClosed={onClosed} onRename={() => startEditing(document.querySelector("[data-menu]"))} />
      <Gap />
      <Item onSelect={() => onToggle(issue)}>
        <SquareCheckIcon />
        {isPicked ? "Unselect" : "Select"}
        <Hint id="pick" />
      </Item>
      <Item onSelect={() => onOnly(issue.repo)}>
        <FilterIcon />
        <span className="truncate">Show only {short(issue.repo)}</span>
      </Item>
      {wide && (
        <Item onSelect={() => onPin([issue.repo])}>
          <Columns3Icon />
          <span className="truncate">Open {short(issue.repo)} as panel</span>
        </Item>
      )}
      {children}
      <Gap />
      <Item onSelect={() => onCopy(issue.url)}>
        <LinkIcon />
        Copy link
        <Hint id="copy" />
      </Item>
      <Item onSelect={() => onCopy(issue.title)}>
        <TypeIcon />
        Copy title
      </Item>
      <Item onSelect={() => onCopy(keyOf(issue))}>
        <HashIcon />
        Copy number
      </Item>
    </>
  )
}

type PickerProps = {
  names: string[]
  picked: string[]
  onChange: (names: string[]) => void
  what?: string
  textOf?: (name: string) => string
  // Also the heading of its group.
  noteOf?: (name: string) => string
  colorOf?: (name: string) => string | undefined
  // Of the account that the name belongs to.
  pictures?: boolean
  // Off where picking everything makes no sense.
  all?: boolean
  // For one choice that closes the list.
  single?: boolean
  // What a rule leaves out. Alt and a click leaves one out, or takes it back in.
  out?: string[]
  onOut?: (name: string) => void
  // For a window that is there for this list only.
  autoFocus?: boolean
  className?: string
}
// A shorter list shows everything at once anyway.
const LONG = 6
const NONE: { recent: string[]; pinned: string[] } = { recent: [], pinned: [] }
// A filter for repos, labels or people, in the popover on wide screens and in the filter drawer on phones.
export function Picker({ names, picked, onChange, what = "repo", textOf = short, noteOf = ownerOf, colorOf, pictures = what === "repo", all: hasAll = true, single = false, out = [], onOut, autoFocus = false, className }: PickerProps) {
  const [q, setQ] = useState("")
  const shift = useRef(false)
  const alt = useRef(false)
  const anchor = useRef("")
  const counts = use(OpenCounts)
  const remembered = useRemembered(what)
  const isLong = names.length >= LONG
  const { recent, pinned } = isLong ? remembered : NONE
  const sections = sectionsOf({
    all: names,
    text: q,
    idOf: (n) => n,
    wordsOf: (n) => ({ name: textOf(n), more: [n, noteOf(n)] }),
    groupOf: isLong ? noteOf : undefined,
    recent,
    pinned,
    tie: what === "repo" ? (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) : undefined,
  })
  const shown = sections.flatMap((s) => s.rows.map((r) => r.one))
  const free = shown.filter((n) => !out.includes(n))
  const everything = free.length > 0 && free.every((n) => picked.includes(n))
  const all = () => onChange(everything ? picked.filter((n) => !shown.includes(n)) : [...new Set([...picked, ...free])])
  // A marked row is for the keyboard. On a phone it would only scroll the drawer down to itself.
  const isPhone = usePhone()
  function choose(n: string) {
    if (onOut && (alt.current || out.includes(n))) return onOut(n)
    if (single || !picked.includes(n)) memory.add(what, { id: n })
    if (hasAll && shift.current && anchor.current) onChange([...new Set([...picked, ...between(free, anchor.current, n)])])
    else onChange(toggled(picked, n))
    anchor.current = n
  }
  const everyRow = hasAll && (
    <CommandItem value=" all" onSelect={all} data-tip="Select all" {...keyHint("pickAll")} className="max-md:min-h-11">
      <Checkbox tabIndex={-1} aria-hidden checked={everything || (shown.some((n) => picked.includes(n)) && "indeterminate")} className="pointer-events-none" />
      All
      {picked.length > 0 && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{picked.length} selected</span>}
    </CommandItem>
  )
  return (
    <Command
      shouldFilter={false}
      value={isPhone ? "-" : undefined}
      className={cn("bg-transparent", className)}
      onClickCapture={(e) => {
        shift.current = e.shiftKey
        alt.current = e.altKey
      }}
      onKeyDownCapture={(e) => {
        shift.current = e.shiftKey
        alt.current = e.altKey
        const active = e.currentTarget.querySelector<HTMLElement>("[data-name][data-selected=true]")?.dataset.name
        if (active && isLong && isStroke(e.nativeEvent, KEYS.pin.keys[0])) {
          e.preventDefault()
          return memory.pin(what, { id: active })
        }
        // With text in the field, the keys belong to the text.
        if (active && !q && recent.includes(active) && isStroke(e.nativeEvent, KEYS.forget.keys[0])) {
          e.preventDefault()
          return memory.remove(what, active)
        }
        if (!hasAll || e.key.toLowerCase() !== "a" || !(e.ctrlKey || e.metaKey) || (q && !e.shiftKey)) return
        e.preventDefault()
        all()
      }}
    >
      <CommandInput autoFocus={autoFocus && !isPhone} placeholder={`Search ${what}s`} aria-label={`Search ${what}s`} value={q} onValueChange={setQ} />
      <CommandList className="max-md:max-h-none max-md:overflow-visible">
        <CommandEmpty>Nothing found.</CommandEmpty>
        <div onPointerDown={(e) => hasAll && startMarquee(e, picked, onChange, true)}>
          {/* Enter takes the first hit, so it comes after them in a search. */}
          {shown.length > 0 && !q.trim() && hasAll && <CommandGroup className={sections.length > 1 ? undefined : "pb-0"}>{everyRow}</CommandGroup>}
          {sections.map(({ id, heading, rows }, at) => (
            <PickerSection key={id} heading={heading} className={!at && !heading && hasAll && !q.trim() ? "pt-0" : undefined} onClear={id === "recent" ? () => memory.clear(what) : undefined}>
              {rows.map(({ one: n, marks }) => {
                const isOut = out.includes(n)
                const isPicked = picked.includes(n)
                const isPinned = pinned.includes(n)
                const text = textOf(n)
                return (
                  <CommandItem
                    key={n}
                    value={n}
                    data-name={n}
                    // Dragging over the rows picks those with a key.
                    data-key={isOut ? undefined : n}
                    data-out={isOut ? n : undefined}
                    className="select-none max-md:min-h-11"
                    onSelect={() => choose(n)}
                  >
                    {isOut ? <BanIcon aria-label="Left out" className="size-4 text-destructive!" /> : !single && <Checkbox tabIndex={-1} aria-hidden checked={isPicked} className="pointer-events-none" />}
                    {pictures && <Owner repo={n} size={20} />}
                    {colorOf && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: `#${colorOf(n)}` }} />}
                    <span className={cn("min-w-0 truncate", isOut && "text-muted-foreground line-through")}>
                      <Marked text={text} marks={marks} />
                    </span>
                    {single && isPicked && <CheckIcon aria-label="Picked" />}
                    <span className="ml-auto max-w-24 shrink-0 truncate text-xs text-muted-foreground">{heading === noteOf(n) ? "" : noteOf(n)}</span>
                    {/* A phone has room for two. */}
                    {isLong && (!isPhone || !onOut || isPinned) && <PinButton name={text} pinned={isPinned} {...keyHint("pin")} onClick={() => memory.pin(what, { id: n })} />}
                    {id === "recent" && <ForgetButton name={text} {...keyHint("forget")} onClick={() => memory.remove(what, n)} />}
                    {/* A finger has no Alt key. */}
                    {isPhone && onOut && !isOut && (
                      <RowButton aria-label={`Leave out ${text}`} onClick={() => onOut(n)}>
                        <BanIcon />
                      </RowButton>
                    )}
                  </CommandItem>
                )
              })}
            </PickerSection>
          ))}
          {shown.length > 0 && q.trim() && hasAll && <CommandGroup className="pt-0">{everyRow}</CommandGroup>}
        </div>
        {onOut && !isPhone && shown.length > 0 && <p className="px-3 pt-1 pb-2 text-xs text-muted-foreground">{ALT} click leaves one out</p>}
      </CommandList>
    </Command>
  )
}
