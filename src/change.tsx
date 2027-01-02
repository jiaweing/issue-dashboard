import { ArrowLeftIcon, ChevronRightIcon, CircleCheckIcon, CircleSlashIcon, CopyIcon, ExternalLinkIcon, RotateCwIcon } from "lucide-react"
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react"
import { Skeleton } from "skullet/react"
import { Picker } from "@/board"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerBody, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { type Asking, ask, closeIssues, createIssue, deleteComment, draftOf, openWindow, type Options, readOptions, readTemplates, type Reason, rerun, type Run, setDraft, setLabels, setPeople, useActions, useDraft } from "@/lib/actions"
import { ago, type Issue, short, type Target } from "@/lib/issues"
import { type KeyId, keyHint } from "@/lib/keys"
import { isStroke } from "@/lib/shortcuts"
import { readTemplate, type Template } from "@/lib/templates"
import { cn } from "@/lib/utils"
import { usePhone } from "@/lib/view"
import { MyAvatar, WritingBox } from "@/writing-box"
import { InsertDrawer } from "@/writing-menu"

const shut = () => openWindow(null)
// Short ones are as high as their content.
const SHORT = ["close", "delete"]
const line = "h-11 w-full justify-start gap-3 px-3 font-normal [&_svg]:text-muted-foreground"

// Escape ends the preview of a text first.
const onEscapeKeyDown = (e: KeyboardEvent) => document.activeElement?.closest("[data-preview]") && e.preventDefault()

// The window for every change that needs a choice or a text. One for the whole page, whoever opens it.
export function ChangeWindow(props: { listed: Issue[]; onOpen: (t: Target) => void }) {
  return (
    <>
      <Changes {...props} />
      <InsertDrawer />
    </>
  )
}
function Changes({ listed, onOpen }: { listed: Issue[]; onOpen: (t: Target) => void }) {
  const { asking } = useActions()
  const phone = usePhone()
  // Keeps its content while it goes away.
  const [last, setLast] = useState<{ asking: Asking; id: number } | null>(null)
  if (asking && asking !== last?.asking) setLast({ asking, id: (last?.id ?? 0) + 1 })
  if (!last) return null
  const body = <Body key={last.id} asking={last.asking} listed={listed} onOpen={onOpen} />
  const onOpenChange = (open: boolean) => !open && shut()
  return phone ? (
    <Drawer key={last.asking.what} open={!!asking} onOpenChange={onOpenChange} expand={!SHORT.includes(last.asking.what)}>
      <DrawerContent aria-describedby={undefined} onEscapeKeyDown={onEscapeKeyDown}>
        {body}
      </DrawerContent>
    </Drawer>
  ) : (
    <Dialog open={!!asking} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        className={cn("top-[12vh] flex max-h-[76vh] translate-y-0 flex-col gap-0 overflow-hidden bg-popover p-0", last.asking.what === "create" ? "sm:max-w-2xl" : "sm:max-w-md")}
        onEscapeKeyDown={onEscapeKeyDown}
      >
        {body}
      </DialogContent>
    </Dialog>
  )
}

function Body({ asking, listed, onOpen }: { asking: Asking; listed: Issue[]; onOpen: (t: Target) => void }) {
  if (asking.what === "close") return <Close {...asking} listed={listed} />
  if ("issues" in asking) return asking.only ? <ChooseOne kind={asking.only} issues={asking.issues} /> : <Choose what={asking.what} issues={asking.issues} />
  if (asking.what === "delete") return <Delete target={asking.target} comment={asking.comment} />
  if (asking.what === "create") return <Create repo={asking.repo} onOpen={onOpen} />
  return <Runs repo={asking.repo} />
}

function Frame({ title, action, onBack, className, children }: { title: string; action?: ReactNode; onBack?: () => void; className?: string; children: ReactNode }) {
  const Title = usePhone() ? DrawerTitle : DialogTitle
  return (
    <>
      <div className="flex min-h-11 shrink-0 items-center gap-1 px-4 md:pt-2">
        {onBack && (
          <Button variant="ghost" size="icon" className="-ml-2 max-md:size-11" aria-label="Back" onClick={onBack}>
            <ArrowLeftIcon />
          </Button>
        )}
        <Title className="min-w-0 flex-1 truncate text-base leading-normal">{title}</Title>
        {action}
      </div>
      <DrawerBody className={cn("px-4 pb-[max(1rem,env(safe-area-inset-bottom))]", className)}>{children}</DrawerBody>
    </>
  )
}
const Act = ({ text, id, disabled, onClick }: { text: string; id?: KeyId; disabled?: boolean; onClick: () => void }) => (
  <Button size="sm" className="max-md:h-11" {...(id && { "data-tip": text, ...keyHint(id) })} disabled={disabled} onClick={onClick}>
    {text}
  </Button>
)
const nameOf = (issues: Issue[]) => (issues.length === 1 ? `#${issues[0].number}` : `${issues.length} issues`)

function Close({ issues, comment, then, listed }: Extract<Asking, { what: "close" }> & { listed: Issue[] }) {
  const open = issues.filter((i) => i.state === "OPEN")
  const [q, setQ] = useState("")
  const run = (reason: Reason, of?: number) => {
    shut()
    closeIssues(open, reason, { of, comment })
    then?.()
  }
  // Only an issue of the same repo can be the original.
  const repo = open.every((i) => i.repo === open[0]?.repo) ? open[0]?.repo : undefined
  const words = q.trim().toLowerCase()
  const number = Number(/^#?(\d+)$/.exec(words)?.[1] ?? 0)
  const isOther = (n: number) => !open.some((i) => i.number === n)
  const found = words ? listed.filter((i) => i.repo === repo && isOther(i.number) && `#${i.number} ${i.title}`.toLowerCase().includes(words)).slice(0, 5) : []
  function submit(e: FormEvent) {
    e.preventDefault()
    if (number && isOther(number)) run("duplicate", number)
  }
  return (
    <Frame title={`${comment ? "Comment and close" : "Close"} ${nameOf(open)}`}>
      <div className="-mx-2">
        <Button variant="ghost" className={line} onClick={() => run("completed")}>
          <CircleCheckIcon />
          Completed
        </Button>
        <Button variant="ghost" className={line} onClick={() => run("not_planned")}>
          <CircleSlashIcon />
          Not planned
        </Button>
        {repo && (
          <form onSubmit={submit}>
            <label className="flex h-11 items-center gap-3 px-3 text-sm whitespace-nowrap [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
              <CopyIcon />
              Duplicate of
              <Input placeholder="Number or title" className="h-9" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            {found.map((i) => (
              <Button key={i.number} type="button" variant="ghost" className={cn(line, "pl-10")} onClick={() => run("duplicate", i.number)}>
                <span className="text-muted-foreground tabular-nums">#{i.number}</span>
                <span className="truncate">{i.title}</span>
              </Button>
            ))}
            {number > 0 && isOther(number) && !found.some((i) => i.number === number) && (
              <Button type="submit" variant="ghost" className={cn(line, "pl-10")}>
                #{number}
              </Button>
            )}
          </form>
        )}
      </div>
    </Frame>
  )
}

function useOptions(repos: string[]) {
  const [options, setOptions] = useState<Options | null>(null)
  const [failed, setFailed] = useState("")
  const [tries, setTries] = useState(0)
  const key = repos.join(" ")
  useEffect(() => {
    if (!key) return
    let stopped = false
    setOptions(null)
    setFailed("")
    Promise.all(key.split(" ").map(readOptions)).then(
      ([first, ...rest]) => {
        if (stopped) return
        // A change for several repos can only use what all of them have.
        setOptions({
          labels: first.labels.filter((l) => rest.every((o) => o.labels.some((other) => other.name === l.name))),
          people: first.people.filter((p) => rest.every((o) => o.people.includes(p))),
        })
      },
      (e) => !stopped && setFailed(e.message),
    )
    return () => {
      stopped = true
    }
  }, [key, tries])
  return { options, failed, retry: () => setTries((n) => n + 1) }
}

const Failed = ({ text, onRetry }: { text: string; onRetry: () => void }) => (
  <div className="space-y-3 py-6 text-center text-sm text-muted-foreground">
    <p>{text}</p>
    <Button variant="secondary" className="max-md:h-11" onClick={onRetry}>
      Try again
    </Button>
  </div>
)

const sampleOptions: Options = { labels: ["bug", "documentation", "enhancement", "question"].map((name) => ({ name, color: "888888" })), people: ["someone", "somebody", "another"] }

type OptionsPickerProps = { what: "labels" | "people"; from: ReturnType<typeof useOptions>; picked: string[]; onChange: (names: string[]) => void; noteOf?: (name: string) => string }
function OptionsPicker({ what, from: { options, failed, retry }, picked, onChange, noteOf = () => "" }: OptionsPickerProps) {
  if (failed) return <Failed text={failed} onRetry={retry} />
  return (
    <Skeleton data={options} sample={sampleOptions} label="Loading">
      {(o) => (
        <Picker
          names={what === "labels" ? o.labels.map((l) => l.name) : o.people}
          picked={picked}
          onChange={onChange}
          all={false}
          // The sample that shows while it loads takes no focus.
          key={o === options ? "real" : "sample"}
          autoFocus={o === options}
          what={what === "labels" ? "label" : "name"}
          textOf={(n) => n}
          noteOf={noteOf}
          colorOf={what === "labels" ? (name) => o.labels.find((l) => l.name === name)?.color : undefined}
          className="-mx-3 w-[calc(100%+1.5rem)]"
        />
      )}
    </Skeleton>
  )
}

function Choose({ what, issues }: { what: "labels" | "people"; issues: Issue[] }) {
  const from = useOptions([...new Set(issues.map((i) => i.repo))])
  const has = (i: Issue) => (what === "labels" ? (i.labels ?? []).map((l) => l.name) : (i.people ?? []))
  // Ticked is what all of them have. What only some have stays as it is, unless it is ticked here.
  const before = has(issues[0]).filter((name) => issues.every((i) => has(i).includes(name)))
  const [picked, setPicked] = useState(before)
  const add = picked.filter((n) => !before.includes(n))
  const remove = before.filter((n) => !picked.includes(n))
  const canSave = !!from.options && add.length + remove.length > 0
  function save() {
    shut()
    if (what === "people") setPeople(issues, add, remove)
    else setLabels(issues, from.options!.labels.filter((l) => add.includes(l.name)), remove)
  }
  return (
    <Frame
      title={`${what === "labels" ? "Labels of" : "Assign"} ${nameOf(issues)}`}
      action={<Act text="Save" id="send" disabled={!canSave} onClick={save} />}
      className="pb-2"
    >
      <div
        onKeyDownCapture={(e) => {
          if (!isStroke(e.nativeEvent, "Mod+Enter")) return
          e.preventDefault()
          e.stopPropagation()
          if (canSave) save()
        }}
      >
        <OptionsPicker what={what} from={from} picked={picked} onChange={setPicked} noteOf={(n) => (issues.length > 1 && !before.includes(n) && issues.some((i) => has(i).includes(n)) ? "On some" : "")} />
      </div>
    </Frame>
  )
}

// One of the labels of a kind takes the place of the one before, at once.
function ChooseOne({ kind, issues }: { kind: "priority" | "type"; issues: Issue[] }) {
  const from = useOptions([...new Set(issues.map((i) => i.repo))])
  const isKind = (name: string) => name.toLowerCase().startsWith(`${kind}:`)
  const labels = from.options?.labels.filter((l) => isKind(l.name))
  const before = (i: Issue) => (i.labels ?? []).map((l) => l.name).filter(isKind)
  const same = before(issues[0]).filter((name) => issues.every((i) => before(i).includes(name)))
  function choose(names: string[]) {
    const name = names.find((n) => !same.includes(n)) ?? ""
    shut()
    setLabels(issues, labels!.filter((l) => l.name === name), [...new Set(issues.flatMap(before))].filter((n) => n !== name))
  }
  return (
    <Frame title={`${kind === "priority" ? "Priority" : "Type"} of ${nameOf(issues)}`} className="pb-2">
      {labels && !labels.length ? (
        <p className="py-6 text-center text-sm text-pretty text-muted-foreground">
          {issues.every((i) => i.repo === issues[0].repo) ? short(issues[0].repo) : "One of these repos"} has no labels that begin with “{kind}:”.
        </p>
      ) : (
        <OptionsPicker what="labels" from={{ ...from, options: from.options && { ...from.options, labels: labels! } }} picked={same} onChange={choose} />
      )}
    </Frame>
  )
}

function Delete({ target, comment }: { target: Target; comment: number }) {
  return (
    <Frame title="Delete this comment?">
      <div className="flex gap-2 pt-2 md:justify-end">
        <Button variant="ghost" className="max-md:h-11 max-md:flex-1" onClick={shut}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          className="max-md:h-11 max-md:flex-1"
          onClick={() => {
            shut()
            deleteComment(target, comment)
          }}
        >
          Delete
        </Button>
      </div>
    </Frame>
  )
}

const LAST_REPO = "issues-new-repo"
// An issue that was begun goes on where it was.
export const lastRepo = () => ((draftOf("new title") || draftOf("new body")) && draftOf("new repo")) || (localStorage.getItem(LAST_REPO) ?? "")
const NEW = ["new title", "new body", "new repo", "new labels", "new people"]
const namesIn = (draft: string) => draftOf(draft).split("\n").filter(Boolean)

// Without templates, or when they can not be read, there is simply nothing to choose.
function useTemplates(repo: string) {
  const [templates, setTemplates] = useState<Template[]>([])
  useEffect(() => {
    let stopped = false
    setTemplates([])
    if (repo)
      readTemplates(repo)
        .then((files) => Promise.all(files.map(readTemplate)))
        .then((all) => !stopped && setTemplates(all.filter((t) => t !== null)), () => {})
    return () => {
      stopped = true
    }
  }, [repo])
  return templates
}
const BLANK: Template = { id: "", name: "Blank issue", about: "", title: "", body: "", labels: [], people: [] }

function Create({ repo: first, onOpen }: { repo: string; onOpen: (t: Target) => void }) {
  const { repos } = useActions()
  const [repo, setRepo] = useState(first)
  const [page, setPage] = useState<"form" | "repo" | "template" | "labels" | "people">(first ? "form" : "repo")
  // Labels and people of a draft belong to its repo.
  const isDraft = draftOf("new repo") === first
  const [labels, setLabelNames] = useState(() => (isDraft ? namesIn("new labels") : []))
  const [people, setPeopleNames] = useState(() => (isDraft ? namesIn("new people") : []))
  const [used, setUsed] = useState(BLANK)
  const templates = useTemplates(repo)
  const [busy, setBusy] = useState(false)
  const title = useDraft("new title")
  const body = useDraft("new body")
  const from = useOptions(repo ? [repo] : [])
  const names = useMemo(() => [...repos.keys()].sort((a, b) => short(a).localeCompare(short(b))), [repos])
  const back = () => setPage("form")
  useEffect(() => {
    setDraft("new repo", repo)
    setDraft("new labels", labels.join("\n"))
    setDraft("new people", people.join("\n"))
  }, [repo, labels, people])

  async function start(next: Template) {
    // What somebody wrote stays, and the template comes after it.
    const isOwn = (text: string, of: "title" | "body") => !!text.trim() && !templates.some((t) => t[of] === text)
    if (!isOwn(title, "title")) setDraft("new title", next.title)
    setDraft("new body", !isOwn(body, "body") ? next.body : next.body ? `${body.trimEnd()}\n\n${next.body}` : body)
    setUsed(next)
    back()
    // GitHub refuses labels and people that the repo does not have.
    const has = await readOptions(repo).catch(() => null)
    if (!has) return
    const swap = (names: string[], old: string[], add: string[], all: string[]) => [...new Set([...names.filter((n) => !old.includes(n)), ...all.filter((n) => add.some((a) => a.toLowerCase() === n.toLowerCase()))])]
    setLabelNames((names) => swap(names, used.labels, next.labels, has.labels.map((l) => l.name)))
    setPeopleNames((names) => swap(names, used.people, next.people, has.people))
  }

  async function save() {
    if (busy || !title.trim()) return
    setBusy(true)
    const number = await createIssue({ repo, title: title.trim(), body, labels, people })
    setBusy(false)
    if (!number) return
    localStorage.setItem(LAST_REPO, repo)
    for (const draft of NEW) setDraft(draft, "")
    shut()
    onOpen({ repo, number })
  }

  if (page === "repo")
    return (
      <Frame title="New issue in" onBack={repo ? back : undefined} className="pb-2">
        <Picker
          names={names}
          picked={repo ? [repo] : []}
          all={false}
          className="-mx-3 w-[calc(100%+1.5rem)]"
          onChange={(next) => {
            const to = next.at(-1) ?? repo
            // Labels and people belong to a repo.
            if (to !== repo) {
              setLabelNames([])
              setPeopleNames([])
              setUsed(BLANK)
            }
            setRepo(to)
            back()
          }}
        />
      </Frame>
    )
  if (page === "template")
    return (
      <Frame title="Template" onBack={back} className="px-2 pb-2">
        {[...templates, BLANK].map((t) => (
          <Button key={t.id} variant="ghost" className={cn(line, "h-auto min-h-11 py-2 whitespace-normal")} onClick={() => start(t)}>
            <span className="min-w-0 flex-1 text-left wrap-anywhere">
              {t.name}
              {t.about && <span className="block text-xs text-pretty text-muted-foreground">{t.about}</span>}
            </span>
          </Button>
        ))}
      </Frame>
    )
  if (page !== "form")
    return (
      <Frame title={page === "labels" ? "Labels" : "Assignees"} onBack={back} className="pb-2">
        <OptionsPicker what={page} from={from} picked={page === "labels" ? labels : people} onChange={page === "labels" ? setLabelNames : setPeopleNames} />
      </Frame>
    )
  const rows = [
    { to: "repo", text: "Repo", value: short(repo) },
    ...(templates.length ? [{ to: "template", text: "Template", value: used.id && used.name } as const] : []),
    { to: "labels", text: "Labels", value: labels.join(", ") },
    { to: "people", text: "Assignees", value: people.join(", ") },
  ] as const
  return (
    <Frame title="New issue" action={<Act text={busy ? "Creating" : "Create"} disabled={busy || !title.trim()} onClick={save} />} className="space-y-2">
      <div className="flex gap-2">
        <MyAvatar className="mt-1.5 max-md:mt-2.5" />
        <div className="min-w-0 flex-1 space-y-2">
          <Input
            autoFocus
            aria-label="Title"
            placeholder="Title"
            maxLength={256}
            className="max-md:h-11"
            disabled={busy}
            value={title}
            onChange={(e) => setDraft("new title", e.target.value)}
            onKeyDown={(e) => {
              if (!isStroke(e.nativeEvent, "Mod+Enter")) return
              e.preventDefault()
              save()
            }}
          />
          <WritingBox repo={repo} label="Description" placeholder="Description" fieldClass="min-h-32" disabled={busy} value={body} onChange={(to) => setDraft("new body", to)} onSend={save} />
        </div>
      </div>
      <div className="-mx-2">
        {rows.map((r) => (
          <Button key={r.to} variant="ghost" className={cn(line, "px-2 has-[>svg]:px-2 md:h-9")} disabled={busy} onClick={() => setPage(r.to)}>
            {r.text}
            <span className="ml-auto min-w-0 truncate text-muted-foreground">{r.value || "None"}</span>
            <ChevronRightIcon />
          </Button>
        ))}
      </div>
    </Frame>
  )
}

// GitHub's words for the state of a run.
const STATES: Record<string, { text: string; look: string }> = {
  success: { text: "Passed", look: "bg-open" },
  failure: { text: "Failed", look: "bg-destructive" },
  timed_out: { text: "Timed out", look: "bg-destructive" },
  startup_failure: { text: "Did not start", look: "bg-destructive" },
  action_required: { text: "Needs approval", look: "bg-destructive" },
  cancelled: { text: "Cancelled", look: "bg-muted-foreground" },
  skipped: { text: "Skipped", look: "bg-muted-foreground" },
  in_progress: { text: "Running", look: "bg-primary animate-pulse" },
}
const ENDED = ["success", "failure", "timed_out", "startup_failure", "action_required", "cancelled", "skipped", "neutral", "stale"]
const stateOf = (run: Run) => STATES[run.state ?? ""] ?? (ENDED.includes(run.state ?? "") ? { text: "Ended", look: "bg-muted-foreground" } : { text: "Waiting", look: "bg-muted-foreground animate-pulse" })
const AGAIN = ["failure", "timed_out", "cancelled"]
const RUNS_MS = 15_000
const sampleRuns: Run[] = Array.from({ length: 6 }, (_, id) => ({ id, name: "build", title: "A short line that says what changed", state: "success", branch: "main", at: new Date().toISOString(), url: "#" }))

function Runs({ repo }: { repo: string }) {
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [failed, setFailed] = useState("")
  const [started, setStarted] = useState<number[]>([])
  const [turn, setTurn] = useState(0)
  const moving = !!runs?.some((r) => !ENDED.includes(r.state ?? ""))
  useEffect(() => {
    let stopped = false
    ask({ what: "runs", repo }).then(
      (next) => {
        if (stopped) return
        setRuns(next)
        setFailed("")
        setStarted([])
      },
      (e) => !stopped && setFailed(e.message),
    )
    return () => {
      stopped = true
    }
  }, [repo, turn])
  // While something runs, the list follows it.
  useEffect(() => {
    if (!moving) return
    const timer = setInterval(() => !document.hidden && setTurn((n) => n + 1), RUNS_MS)
    return () => clearInterval(timer)
  }, [moving])
  async function again(run: Run) {
    setStarted((s) => [...s, run.id])
    if (await rerun(repo, run.id)) setTimeout(() => setTurn((n) => n + 1), 1_500)
    else setStarted((s) => s.filter((id) => id !== run.id))
  }
  return (
    <Frame
      title={`Actions of ${short(repo)}`}
      action={
        <Button variant="ghost" size="icon" className="max-md:size-11" asChild>
          <a href={`https://github.com/${repo}/actions`} target="_blank" rel="noopener noreferrer" aria-label="Open on GitHub" data-tip="Open on GitHub">
            <ExternalLinkIcon />
          </a>
        </Button>
      }
      className="px-2 pb-2"
    >
      {failed && !runs ? (
        <Failed text={failed} onRetry={() => setTurn((n) => n + 1)} />
      ) : (
        <Skeleton data={runs} sample={sampleRuns} label="Loading runs">
          {(list) =>
            list.length ? (
              <div>
                {list.map((r) => {
                  const state = stateOf(r)
                  return (
                    <div key={r.id} className="flex items-center rounded-md text-sm hover:bg-foreground/5">
                      <a href={r.url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                        <span className={cn("size-2 shrink-0 rounded-full", state.look)} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{r.title}</span>
                          <span className="block truncate text-xs text-muted-foreground">{[state.text, r.name, r.branch].filter(Boolean).join(" · ")}</span>
                        </span>
                        <span data-time={r.at} className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {ago(r.at)}
                        </span>
                      </a>
                      {AGAIN.includes(r.state ?? "") && (
                        <Button variant="ghost" size="icon" className="max-md:size-11" disabled={started.includes(r.id)} aria-label="Run the failed jobs again" data-tip="Run the failed jobs again" onClick={() => again(r)}>
                          <RotateCwIcon />
                        </Button>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">No workflow ran in this repo yet.</p>
            )
          }
        </Skeleton>
      )}
    </Frame>
  )
}
