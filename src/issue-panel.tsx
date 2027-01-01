import DOMPurify from "dompurify"
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, ExternalLinkIcon, LinkIcon, Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react"
import { memo, type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { Skeleton } from "skullet/react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { ago, type Detail, isPlainClick, type Issue, short, type Tag, type Target } from "@/lib/issues"
import { cn } from "@/lib/utils"

const PHONE = "(max-width: 767px)"
const ISSUE_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)(?:#.*)?$/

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

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName !== "A") return
  node.setAttribute("target", "_blank")
  node.setAttribute("rel", "noopener noreferrer")
})
const clean = (html: string) =>
  DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ["style", "form", "button"], FORBID_ATTR: ["style", "id", "name"] })

function usePhone() {
  return useSyncExternalStore(
    (changed) => {
      const query = matchMedia(PHONE)
      query.addEventListener("change", changed)
      return () => query.removeEventListener("change", changed)
    },
    () => matchMedia(PHONE).matches,
  )
}

const known = new Map<string, Detail>()

async function load({ repo, number }: Target, more: { at?: string; before?: string }, signal?: AbortSignal): Promise<Detail> {
  const query = new URLSearchParams({ repo, number: String(number), ...more })
  const limit = AbortSignal.timeout(30_000)
  const res = await fetch(`/api/issue?${query}`, { signal: signal ? AbortSignal.any([signal, limit]) : limit })
  if (!res.ok) throw new Error(res.status === 404 ? "This issue is not available here." : "The issue could not be loaded.")
  return res.json()
}

// A refresh brings the newest comments. Older ones that are already on screen stay.
function join(old: Detail | undefined, next: Detail): Detail {
  const first = next.comments[0]?.at
  const older = old && first ? old.comments.filter((c) => c.at < first) : []
  return older.length ? { ...next, comments: [...older, ...next.comments], before: old!.before } : next
}

// `at` is the last change that the list knows, so an open issue follows along.
function useDetail(target: Target | null, at: string | undefined) {
  const key = target ? `${target.repo}/${target.number}` : ""
  const [, render] = useState(0)
  const [failed, setFailed] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    if (!target) return
    const stop = new AbortController()
    setFailed(null)
    load(target, at ? { at } : {}, stop.signal).then(
      (next) => {
        known.set(key, join(known.get(key), next))
        render((n) => n + 1)
      },
      (e) => {
        if (!stop.signal.aborted) setFailed(e.name === "Error" ? e.message : "The issue could not be loaded.")
      },
    )
    return () => stop.abort()
  }, [key, at, tries])

  const detail = known.get(key) ?? null
  async function more() {
    if (!target || !detail?.before) return
    setLoadingMore(true)
    try {
      const older = await load(target, { before: detail.before })
      const now = known.get(key) ?? detail
      known.set(key, { ...now, comments: [...older.comments, ...now.comments], before: older.before })
    } catch {
      // The button stays, so it can be pressed again.
    }
    setLoadingMore(false)
  }
  return { detail, failed: detail ? null : failed, retry: () => setTries((n) => n + 1), more, loadingMore }
}

const Html = memo(function Html({ html, repos, onOpen }: { html: string; repos: Set<string>; onOpen: (t: Target) => void }) {
  const safe = useMemo(() => ({ __html: clean(html) }), [html])
  return (
    <div
      className="prose-issue"
      onClick={(e) => {
        const link = (e.target as Element).closest("a")
        const found = link && isPlainClick(e) && ISSUE_URL.exec(link.href)
        if (!found || !repos.has(found[1])) return
        e.preventDefault()
        onOpen({ repo: found[1], number: Number(found[2]) })
      }}
      dangerouslySetInnerHTML={safe}
    />
  )
})

export function Tags({ labels, max = 99 }: { labels: Tag[] | undefined; max?: number }) {
  if (!labels?.length) return null
  return (
    <span className="flex flex-wrap gap-1">
      {labels.slice(0, max).map((l) => (
        <Badge key={l.name} variant="secondary" className="max-w-full gap-1.5 font-normal">
          <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: `#${l.color}` }} />
          <span className="truncate">{l.name}</span>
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
    <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={copied ? "Link copied" : "Copy link"} title="Copy link" onClick={() => navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => {})}>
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
  onClose: () => void
}

export function IssuePanel({ target, issue, repos, prev, next, onStep, onOpen, onClose }: Props) {
  const phone = usePhone()
  const [tall, setTall] = useState(false)
  const text = useRef<HTMLDivElement>(null)
  // Keeps the last issue on screen while the panel slides away.
  const [last, setLast] = useState<{ target: Target; issue: Issue | undefined } | null>(null)
  if (target && (last?.target !== target || last.issue !== issue)) setLast({ target, issue })
  const shown = target ? { target, issue } : last
  const { detail, failed, retry, more, loadingMore } = useDetail(target ?? last?.target ?? null, shown?.issue?.updatedAt)

  useEffect(() => {
    if (!target) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const to = e.key === "j" ? next : e.key === "k" ? prev : undefined
      if (to) onStep(to)
    }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  })

  useEffect(() => text.current?.scrollTo(0, 0), [target])

  if (!shown) return null
  const { repo, number } = shown.target
  const title = detail?.title ?? shown.issue?.title ?? `${short(repo)} #${number}`
  const state = shown.issue?.state ?? detail?.state
  const url = detail?.url ?? shown.issue?.url ?? `https://github.com/${repo}/issues/${number}`
  const Title = phone ? DrawerTitle : SheetTitle

  const content: ReactNode = (
    <>
      <div className="flex shrink-0 items-center gap-1 px-4 pt-2 md:px-6 md:pt-4">
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          {short(repo)} #{number}
        </span>
        <Button variant="ghost" size="icon" className="max-md:size-11" aria-label="Previous issue" title="Previous (K)" disabled={!prev} onClick={() => prev && onStep(prev)}>
          <ChevronUpIcon />
        </Button>
        <Button variant="ghost" size="icon" className="max-md:size-11" aria-label="Next issue" title="Next (J)" disabled={!next} onClick={() => next && onStep(next)}>
          <ChevronDownIcon />
        </Button>
        <CopyLink />
        <Button variant="ghost" size="icon" className="max-md:size-11" asChild>
          <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open on GitHub" title="Open on GitHub">
            <ExternalLinkIcon />
          </a>
        </Button>
        {phone ? (
          <Button variant="ghost" size="icon" className="size-11" aria-label={tall ? "Make smaller" : "Make taller"} onClick={() => setTall(!tall)}>
            {tall ? <Minimize2Icon /> : <Maximize2Icon />}
          </Button>
        ) : (
          <Button variant="ghost" size="icon" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <XIcon />
          </Button>
        )}
      </div>
      <div ref={text} tabIndex={-1} className="min-h-0 outline-none flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 pt-2 pb-10 md:px-6">
        <div className="space-y-3">
          <Title className="text-xl leading-snug wrap-anywhere">{title}</Title>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {state && (
              <Badge variant="secondary" className="gap-1.5">
                <span className={cn("size-1.5 rounded-full", state === "OPEN" ? "bg-open" : "bg-closed")} />
                {state === "OPEN" ? "Open" : "Closed"}
              </Badge>
            )}
            {detail && (
              <span title={new Date(detail.createdAt).toLocaleString()}>
                {detail.by} opened it {ago(detail.createdAt)} ago
              </span>
            )}
          </div>
          <Tags labels={detail?.labels ?? shown.issue?.labels} />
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
                {d.html && <Html html={d.html} repos={repos} onOpen={onOpen} />}
                {d.total > 0 && (
                  <section className="space-y-3" aria-label="Comments">
                    <h3 className="text-sm font-medium">
                      {d.total} {d.total === 1 ? "comment" : "comments"}
                    </h3>
                    {d.comments.toReversed().map((c) => (
                      <article key={c.id} className="space-y-2 rounded-lg bg-muted/50 p-4">
                        <p className="flex justify-between gap-3 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">{c.by}</span>
                          <a href={c.url} target="_blank" rel="noopener noreferrer" title={new Date(c.at).toLocaleString()} className="rounded-sm outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
                            {ago(c.at)}
                          </a>
                        </p>
                        <Html html={c.html} repos={repos} onOpen={onOpen} />
                      </article>
                    ))}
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
      </div>
    </>
  )

  const onOpenChange = (open: boolean) => !open && onClose()
  return phone ? (
    <Drawer open={!!target} onOpenChange={onOpenChange}>
      <DrawerContent aria-describedby={undefined} className={cn("outline-none data-[vaul-drawer-direction=bottom]:max-h-none", tall ? "h-[92dvh]" : "h-[55dvh]")}>
        {content}
      </DrawerContent>
    </Drawer>
  ) : (
    <Sheet open={!!target} onOpenChange={onOpenChange}>
      <SheetContent
        aria-describedby={undefined}
        className="w-[min(46rem,90vw)]"
        onOpenAutoFocus={(e) => {
          // The text gets the focus, so the arrow keys scroll it.
          e.preventDefault()
          text.current?.focus()
        }}
      >
        {content}
      </SheetContent>
    </Sheet>
  )
}
