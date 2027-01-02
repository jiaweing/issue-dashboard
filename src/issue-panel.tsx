import { CheckIcon, ChevronDownIcon, ChevronUpIcon, ExternalLinkIcon, LinkIcon, XIcon } from "lucide-react"
import { createContext, type ReactNode, type RefObject, use, useEffect, useMemo, useRef, useState } from "react"
import { Skeleton } from "skullet/react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerBody, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { ResizableGrip } from "@/components/ui/resizable"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Editable, startEditing } from "@/editable"
import { Html } from "@/html"
import { askLogin, setTitle, useActions } from "@/lib/actions"
import { keyHint } from "@/lib/keys"
import { memory } from "@/lib/memory"
import { ago, type Detail, type Issue, keyOf, short, type Tag, type Target } from "@/lib/issues"
import { readDetail } from "@/lib/source"
import { useSwipe } from "@/lib/touch"
import { cn } from "@/lib/utils"
import { usePhone } from "@/lib/view"
import { Pictures, type Viewer } from "@/pictures"
import { Avatar } from "@/tip"
import { CommentBox, commentIn, DESCRIPTION, IssueButtons, NoteText, OwnComment, TextForm, useTextEdit } from "@/writing"

const sample: Detail = {
  title: "A short line that says what the issue is about",
  url: "#",
  state: "OPEN",
  by: "someone",
  createdAt: new Date().toISOString(),
  closedAt: null,
  html: "<p>A few lines that say what is wrong, where it happens and what should happen instead of it.</p><p>A second part with the steps, in about the same number of words as most issues have.</p>",
  labels: [],
  total: 2,
  before: null,
  comments: ["a", "b"].map((id) => ({ id, by: "someone", at: new Date().toISOString(), url: "#", html: "<p>A comment that says what changed and what comes next for this issue.</p>" })),
}

const known = new Map<string, { detail: Detail; at: string | undefined; turn: number; loaded: number }>()
// The links to private pictures stop working after five minutes.
const KEEP_MS = 4 * 60_000
const AGAIN_MS = 15_000

// The board on screen: it decides where an issue is read from.
export const BoardName = createContext("")

// A refresh brings the newest comments. Older ones that are already on screen stay.
function join(old: Detail | undefined, next: Detail): Detail {
  const first = next.comments[0]?.at
  const older = old && first && next.before ? old.comments.filter((c) => c.at < first) : []
  return older.length ? { ...next, comments: [...older, ...next.comments], before: old!.before } : next
}

// `at` is the last change that the list knows, so an open issue follows along.
export function useDetail(target: Target | null, at: string | undefined) {
  const board = use(BoardName)
  const key = target ? `${target.repo}/${target.number}` : ""
  // A change from here shows before the list knows it.
  const { turns } = useActions()
  const turn = (target && turns.get(keyOf(target))) ?? 0
  const [, render] = useState(0)
  const [failed, setFailed] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    setFailed(null)
    const have = known.get(key)
    if (!target || (have && have.at === at && have.turn === turn && Date.now() - have.loaded < KEEP_MS)) return
    const stop = new AbortController()
    let timer = 0
    readDetail(target, at ? { at } : {}, board, stop.signal).then(
      (next) => {
        known.set(key, { detail: join(known.get(key)?.detail, next), at, turn, loaded: Date.now() })
        render((n) => n + 1)
      },
      (e) => {
        if (stop.signal.aborted) return
        setFailed(e.name === "Error" ? e.message : "The issue could not be loaded.")
        // An older text stays on screen without a button to try again.
        if (known.has(key)) timer = window.setTimeout(() => setTries((n) => n + 1), AGAIN_MS)
      },
    )
    return () => {
      stop.abort()
      clearTimeout(timer)
    }
  }, [key, at, turn, tries, board])

  const have = known.get(key)
  const detail = have?.detail ?? null
  // The list may know more than a text that was read before the last change.
  const isOld = !!have && (have.at !== at || have.turn !== turn)
  async function more() {
    if (!target || !detail?.before) return
    setLoadingMore(true)
    try {
      const older = await readDetail(target, { before: detail.before }, board)
      const now = known.get(key)
      if (now) known.set(key, { ...now, detail: { ...now.detail, comments: [...older.comments, ...now.detail.comments], before: older.before } })
    } catch {
      // The button stays, so it can be pressed again.
    }
    setLoadingMore(false)
  }
  return { detail, isOld, failed: detail ? null : failed, retry: () => setTries((n) => n + 1), more, loadingMore }
}

type TagsProps = { labels: Tag[] | undefined; max?: number; onRename?: (from: string, to: string) => void; onRenaming?: (on: boolean) => void }
export function Tags({ labels, max = 99, onRename, onRenaming }: TagsProps) {
  if (!labels?.length) return null
  return (
    <span className="flex flex-wrap gap-1">
      {labels.slice(0, max).map((l) => (
        <Badge key={l.name} variant="secondary" className="max-w-full gap-1.5 font-normal">
          <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: `#${l.color}` }} />
          {onRename ? <Editable className="truncate" value={l.name} label="Label" maxLength={50} onSave={(to) => onRename(l.name, to)} onEditing={onRenaming} /> : <span className="truncate">{l.name}</span>}
        </Badge>
      ))}
    </span>
  )
}

function CopyLink() {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={copied ? "Link copied" : "Copy link"} data-tip={copied ? "Copied" : "Copy link"} {...keyHint("copy")} onClick={() => navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => {})}>
      {copied ? <CheckIcon /> : <LinkIcon />}
    </Button>
  )
}

type Props = {
  target: Target | null
  issue: Issue | undefined
  repos: Set<string>
  prev: Target | undefined
  next: Target | undefined
  onStep: (t: Target) => void
  onOpen: (t: Target) => void
  onLabel: (issue: Issue, from: string, to: string) => void
  onClose: () => void
  // The open issue as it is now, for the keys. Empty when it may not be changed from here.
  mineRef: RefObject<Issue | null>
  // The issue that a comment is to be written for, as soon as it is there.
  replyTo: string
  onReply: () => void
  // Gives the focus back to the lists.
  onGone: () => void
}

const WIDTH = 736
const fit = (width: number) => Math.round(Math.min(Math.max(width, 380), innerWidth * 0.95))

// Drag the left edge of the panel. A double click brings the first width back.
function Edge({ width, onWidth }: { width: number; onWidth: (w: number) => void }) {
  const [drag, setDrag] = useState(false)
  const keys: Record<string, number> = { ArrowLeft: 40, ArrowRight: -40 }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the issue"
      aria-valuenow={width}
      aria-valuemin={380}
      tabIndex={0}
      data-tip="Drag to resize"
      className="group/edge absolute inset-y-0 left-0 z-10 flex w-4 cursor-col-resize touch-none items-center justify-center outline-none"
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag(true)
      }}
      onPointerMove={(e) => drag && onWidth(innerWidth - e.clientX)}
      onPointerUp={() => setDrag(false)}
      onPointerCancel={() => setDrag(false)}
      onDoubleClick={() => onWidth(WIDTH)}
      onKeyDown={(e) => {
        if (!keys[e.key]) return
        e.preventDefault()
        onWidth(width + keys[e.key])
      }}
    >
      <ResizableGrip className={cn("group-hover/edge:h-12 group-hover/edge:bg-foreground/40 group-focus-visible/edge:bg-ring", drag && "h-12 bg-foreground/60")} />
    </div>
  )
}

export function IssuePanel({ target, issue, repos, prev, next, onStep, onOpen, onLabel, onClose, mineRef, replyTo, onReply, onGone }: Props) {
  const phone = usePhone()
  const [width, setWidth] = useState(() => Number(localStorage.getItem("issues-panel-width")) || WIDTH)
  const [host, setHost] = useState<HTMLElement | null>(null)
  const viewer = useRef<Viewer>(null)
  const text = useRef<HTMLDivElement>(null)
  useEffect(() => localStorage.setItem("issues-panel-width", String(width)), [width])
  // Keeps the last issue on screen while the panel slides away.
  const [last, setLast] = useState<{ target: Target; issue: Issue | undefined } | null>(null)
  if (target && (last?.target !== target || last.issue !== issue)) setLast({ target, issue })
  const shown = target ? { target, issue } : last
  const { detail, isOld, failed, retry, more, loadingMore } = useDetail(target ?? last?.target ?? null, shown?.issue?.updatedAt)

  const { me, guest, repos: writable, edits, note } = useActions()
  const { edit, start, stop } = useTextEdit(shown?.target)
  const writers = useMemo(() => (detail ? [{ login: detail.by, avatar: detail.avatar }, ...detail.comments.map((c) => ({ login: c.by, avatar: c.avatar }))] : []), [detail])
  const [isRenaming, setRenaming] = useState(false)
  useEffect(() => {
    stop()
    setRenaming(false)
  }, [target])

  // Chrome's scrollTo returns a promise, which React would take for a cleanup.
  useEffect(() => void text.current?.scrollTo(0, 0), [target])
  const swipe = useSwipe((step) => {
    const to = step > 0 ? next : prev
    if (to && !viewer.current?.isOpen()) onStep(to)
  })

  const ready = !!detail
  // Also one that is in none of the lists, with the name to show it by.
  const [openKey, openTitle] = [target && keyOf(target), issue?.title ?? detail?.title]
  useEffect(() => {
    if (openKey && openTitle) memory.add("issue", { id: openKey, text: openTitle })
  }, [openKey, openTitle])
  useEffect(() => {
    if (!replyTo || !target || !ready || replyTo !== keyOf(target)) return
    // The skeleton has a box too, which goes away with the focus. So it tries until the real one has it.
    const timer = setInterval(() => {
      const box = [...(host?.querySelectorAll<HTMLElement>("[data-reply] textarea, [data-reply] [contenteditable=true]") ?? [])].find((el) => !el.closest("[inert], [aria-hidden=true], [aria-busy=true]"))
      if (!box) return
      if (box === document.activeElement) return onReply()
      box.focus({ preventScroll: true })
      box.scrollIntoView({ block: "center" })
    }, 30)
    // Whoever goes on with something else keeps the focus there.
    const stop = new AbortController()
    const drop = (e: Event) => !(e instanceof KeyboardEvent && e.repeat) && onReply()
    addEventListener("keydown", drop, { capture: true, signal: stop.signal })
    addEventListener("pointerdown", drop, { capture: true, signal: stop.signal })
    return () => {
      clearInterval(timer)
      stop.abort()
    }
  }, [replyTo, target, ready, host])

  if (!shown) return null
  const { repo, number } = shown.target
  const change = edits.get(keyOf(shown.target))
  const [first, second] = isOld ? [shown.issue, detail] : [detail, shown.issue]
  const title = change?.title ?? first?.title ?? second?.title ?? `${short(repo)} #${number}`
  const state = change?.state ?? first?.state ?? second?.state
  const labels = change?.labels ?? first?.labels ?? second?.labels
  const people = change?.people ?? first?.people ?? second?.people ?? []
  const url = detail?.url ?? shown.issue?.url ?? `https://github.com/${repo}/issues/${number}`
  const Title = phone ? DrawerTitle : SheetTitle
  // Set when this issue may be changed from here, and for who is not logged in yet. Theirs asks for the login first.
  const mine: Issue | null = state && (guest || writable.has(repo)) ? { what: "updated", updatedAt: "", closedAt: null, ...shown.issue, repo, number, url, title, state, labels, people } : null
  mineRef.current = target ? mine : null

  const content: ReactNode = (
    <Pictures host={host} ref={viewer}>
      <div className="flex shrink-0 items-center gap-1 px-4 md:px-6 md:pt-4">
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          {short(repo)} #{number}
        </span>
        <Button variant="ghost" size="icon" className="max-md:size-11" aria-label="Previous issue" data-tip="Previous" {...keyHint("previous")} disabled={!prev} onClick={() => prev && onStep(prev)}>
          <ChevronUpIcon />
        </Button>
        <Button variant="ghost" size="icon" className="max-md:size-11" aria-label="Next issue" data-tip="Next" {...keyHint("next")} disabled={!next} onClick={() => next && onStep(next)}>
          <ChevronDownIcon />
        </Button>
        <CopyLink />
        <Button variant="ghost" size="icon" className="max-md:size-11" asChild>
          <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open on GitHub" data-tip="Open on GitHub" {...keyHint("github")}>
            <ExternalLinkIcon />
          </a>
        </Button>
        {!phone && (
          <Button variant="ghost" size="icon" aria-label="Close" data-tip="Close" {...keyHint("back")} onClick={onClose}>
            <XIcon />
          </Button>
        )}
      </div>
      {note && (
        <div role="status" className="mx-4 flex shrink-0 rounded-lg bg-muted/50 pl-3 text-sm md:mx-6 md:mt-2">
          <NoteText className="min-w-0 flex-1 justify-between" />
        </div>
      )}
      <DrawerBody ref={text} tabIndex={-1} data-pictures="" {...(phone && swipe)} className="space-y-6 px-4 pt-2 pb-10 outline-none md:px-6">
        <div className="space-y-3">
          <Title className="text-xl leading-snug wrap-anywhere">
            <Editable key={keyOf(shown.target)} className="block" value={title} label="Title" canEdit={!!mine && !guest} onSave={(next) => mine && setTitle(mine, next)} />
          </Title>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {state && (
              <Badge variant="secondary" className="gap-1.5">
                <span className={cn("size-1.5 rounded-full", state === "OPEN" ? "bg-open" : "bg-closed")} />
                {state === "OPEN" ? "Open" : "Closed"}
              </Badge>
            )}
            {detail && (
              <span className="inline-flex items-center gap-2" data-time={detail.createdAt}>
                <Avatar login={detail.by} path={detail.avatar} size={24} />
                {detail.by} opened it {ago(detail.createdAt)} ago
              </span>
            )}
          </div>
          <div key={`labels ${keyOf(shown.target)}`}>
            <Tags labels={labels} onRename={mine && !guest ? (from, to) => onLabel(mine, from, to) : undefined} onRenaming={setRenaming} />
            {isRenaming && <p className="pt-1.5 text-xs text-muted-foreground">The new name shows in every issue of {short(repo)}.</p>}
          </div>
          {people.length > 0 && <p className="text-sm text-muted-foreground">Assigned to {people.join(", ")}</p>}
          {mine && <IssueButtons issue={mine} onTitle={() => askLogin() || startEditing(text.current)} onText={detail ? () => askLogin() || start(DESCRIPTION) : undefined} />}
        </div>
        {failed ? (
          <div className="space-y-3 py-8 text-center text-sm text-muted-foreground">
            <p>{failed}</p>
            <Button variant="secondary" className="max-md:h-11" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : (
          <Skeleton data={detail} sample={sample} label="Loading issue">
            {(d) => (
              <div className="space-y-6">
                {mine && edit?.comment === DESCRIPTION && edit.text !== null ? (
                  <TextForm key={keyOf(mine)} target={shown.target} comment={DESCRIPTION} text={edit.text} people={writers} onDone={stop} />
                ) : (
                  d.html && <Html html={d.html} repos={repos} onOpen={onOpen} />
                )}
                {mine && (
                  <div data-reply="">
                    {guest ? (
                      <Button variant="secondary" className="w-full max-md:h-11" onClick={askLogin}>
                        Log in to comment
                      </Button>
                    ) : (
                      <CommentBox key={keyOf(mine)} issue={mine} people={writers} />
                    )}
                  </div>
                )}
                {d.total > 0 && (
                  <section className="space-y-3" aria-label="Comments">
                    <h3 className="text-sm font-medium">
                      {d.total} {d.total === 1 ? "comment" : "comments"}
                    </h3>
                    {d.comments.toReversed().map((c) => {
                      const id = mine && c.by === me ? commentIn(c.url) : 0
                      const text = id > 0 && edit?.comment === id ? edit.text : null
                      return (
                      <article key={c.id} className="space-y-2 rounded-lg bg-muted/50 p-4">
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Avatar login={c.by} path={c.avatar} size={24} />
                          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{c.by}</span>
                          <a href={c.url} target="_blank" rel="noopener noreferrer" data-time={c.at} className="rounded-sm outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
                            {ago(c.at)}
                          </a>
                          {id > 0 && <OwnComment target={shown.target} comment={id} onEdit={() => start(id)} />}
                        </div>
                        {text === null ? <Html html={c.html} repos={repos} onOpen={onOpen} /> : <TextForm target={shown.target} comment={id} text={text} people={writers} onDone={stop} />}
                      </article>
                      )
                    })}
                    {d.before && (
                      <Button variant="secondary" className="w-full max-md:h-11" disabled={loadingMore} onClick={more}>
                        {loadingMore ? "Loading" : "Show older comments"}
                      </Button>
                    )}
                  </section>
                )}
              </div>
            )}
          </Skeleton>
        )}
      </DrawerBody>
    </Pictures>
  )

  // Escape ends a preview or an edit, or closes an open picture first, then the issue.
  const onEscapeKeyDown = (e: KeyboardEvent) => {
    if (document.activeElement?.closest("[data-edit], [data-preview]")) return e.preventDefault()
    if (!viewer.current?.isOpen()) return
    e.preventDefault()
    viewer.current.close()
  }
  const onOpenChange = (open: boolean) => !open && onClose()
  return phone ? (
    <Drawer open={!!target} onOpenChange={onOpenChange}>
      <DrawerContent ref={setHost} data-issue="" onEscapeKeyDown={onEscapeKeyDown} aria-describedby={undefined} className="data-viewer:transform-none! data-viewer:will-change-auto">
        {content}
      </DrawerContent>
    </Drawer>
  ) : (
    <Sheet open={!!target} onOpenChange={onOpenChange}>
      <SheetContent
        ref={setHost}
        data-issue=""
        aria-describedby={undefined}
        className="w-auto max-w-[95vw]"
        style={{ width }}
        onEscapeKeyDown={onEscapeKeyDown}
        onOpenAutoFocus={(e) => {
          // The text gets the focus, so the arrow keys scroll it.
          e.preventDefault()
          text.current?.focus()
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          onGone()
        }}
      >
        <Edge width={width} onWidth={(w) => setWidth(fit(w))} />
        {content}
      </SheetContent>
    </Sheet>
  )
}
