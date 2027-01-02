import { useSyncExternalStore } from "react"
import { type Answers, gitHub, type Job, markOf, type Question, type Reason, type Result, type Task, work } from "../../actions.mjs"
import { readToken } from "@/lib/github"
import { type Issue, keyOf, short, type State, type Tag, type Target } from "@/lib/issues"
import { recheck, tagNow } from "@/lib/login"

// Changes on GitHub, always with the login of the person who makes them. GitHub decides what it may do.
//   login  The server makes them, with the GitHub login of who is here.
//   token  This browser makes them, with the token that somebody gave it.
//   pc     Only on localhost: the computer that runs the page for itself, with its own login.
//   guest  Nobody is logged in. The buttons are there, and each of them asks for a login.
// Empty where nothing can be changed, such as a copy of the site without a login.
export type Way = "login" | "token" | "pc" | "guest" | ""

export type { Reason }
export type Options = Answers["options"]
export type Run = Answers["runs"][number]
export type Ref = Answers["refs"][number]

// What a row shows from the moment of a change until the lists know it too.
type Edit = Partial<Pick<Issue, "state" | "title" | "labels" | "people">>
type Kept = Edit & { since: number; done: number }
type Note = { text: string; bad?: boolean; undo?: () => void }
// The window that asks for the rest of a change.
export type Asking =
  | { what: "close"; issues: Issue[]; comment?: string; then?: () => void }
  // `only`: one label of this kind, such as `priority:high`.
  | { what: "labels" | "people"; issues: Issue[]; only?: "priority" | "type" }
  | { what: "delete"; target: Target; comment: number }
  | { what: "create" | "runs"; repo: string }
  | { what: "login" }
type Store = {
  guest: boolean
  // Whether it is still being asked what may be changed.
  waiting: boolean
  me: string
  // The path of your picture on avatars.githubusercontent.com.
  picture: string
  // Every repo that may be changed from here, and whether it is private.
  repos: ReadonlyMap<string, boolean>
  edits: ReadonlyMap<string, Kept>
  // How often an issue was changed from here, so that an open one is read again.
  turns: ReadonlyMap<string, number>
  note: Note | null
  asking: Asking | null
}

let store: Store = { guest: false, waiting: false, me: "", picture: "", repos: new Map(), edits: new Map(), turns: new Map(), note: null, asking: null }
const listeners = new Set<() => void>()
function put(change: Partial<Store>) {
  store = { ...store, ...change }
  for (const tell of listeners) tell()
}
const listen = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}
export const useActions = () => useSyncExternalStore(listen, () => store)
// Whether the issues of a repo may be changed from here.
export const useMayWrite = (repo: string) => useSyncExternalStore(listen, () => store.repos.has(repo))
export const isAsking = () => !!store.asking
export const openWindow = (asking: Asking | null) => put({ asking: asking && store.guest ? { what: "login" } : asking })
// True when nobody is logged in. Then the window asks for it, and nothing else happens.
export function askLogin() {
  if (store.guest) openWindow({ what: "login" })
  return store.guest
}

let noteTimer = 0
// `busy` notes stay until the next one.
export function say(text: string, more: Omit<Note, "text"> & { busy?: boolean } = {}) {
  const { busy, ...rest } = more
  clearTimeout(noteTimer)
  put({ note: { text, ...rest } })
  if (!busy) noteTimer = window.setTimeout(() => put({ note: null }), rest.undo ? 10_000 : rest.bad ? 8_000 : 1_800)
}

// Text that is not sent yet outlives the panel it was typed in.
const DRAFTS = "issues-draft:"
const draftListeners = new Set<() => void>()
export function setDraft(key: string, text: string) {
  if (text) sessionStorage.setItem(DRAFTS + key, text)
  else sessionStorage.removeItem(DRAFTS + key)
  for (const tell of draftListeners) tell()
}
const listenToDrafts = (tell: () => void) => {
  draftListeners.add(tell)
  return () => void draftListeners.delete(tell)
}
export const draftOf = (key: string) => sessionStorage.getItem(DRAFTS + key) ?? ""
export const useDraft = (key: string) => useSyncExternalStore(listenToDrafts, () => draftOf(key))

let way: Way = ""
let github: { token: string; go: ReturnType<typeof gitHub> } | null = null
function withToken() {
  const token = readToken()
  if (github?.token !== token)
    github = { token, go: gitHub((path, init) => fetch(`https://api.github.com${path}`, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) })) }
  return github.go
}

// `mine` is the tag of the login that does it. Without one only the PC on localhost answers.
const post = async (body: unknown, mine: string | undefined) => {
  const isMine = mine !== undefined
  const res = await fetch(isMine ? "/api/my/do" : "/api/do", { method: "POST", headers: { "content-type": "application/json", ...(isMine && { "x-login": mine }) }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) }).catch(() => null)
  if (isMine && (res?.status === 401 || res?.status === 409)) recheck()
  return res
}
const why = (status: number | undefined) => (status === 401 ? "You were logged out. Log in again." : status === 409 ? "Another login is in use now, so this stopped." : status === 400 || status === 413 ? "This is too long or not allowed." : "The server is not answering.")
const mineNow = () => (way === "login" ? tagNow() : undefined)

export async function ask<Q extends Question>(question: Q): Promise<Answers[Q["what"]]> {
  if (way === "token") return (await withToken().ask(question)) as Answers[Q["what"]]
  if (way !== "login" && way !== "pc") throw new Error("Log in first.")
  const res = await post({ ask: question }, mineNow())
  const body = await res?.json().catch(() => null)
  if (!res?.ok || !body) throw new Error(body?.error ?? why(res?.status))
  return body
}

type Known<T> = Map<string, { at: number; found: Promise<T> }>
function remember<T>(known: Known<T>, repo: string, read: () => Promise<T>, minutes = 5) {
  const have = known.get(repo)
  if (have && Date.now() - have.at < minutes * 60_000) return have.found
  const found = read()
  known.set(repo, { at: Date.now(), found })
  found.catch(() => known.delete(repo))
  return found
}
const options: Known<Options> = new Map()
export const readOptions = (repo: string) => remember(options, repo, () => ask({ what: "options", repo }))
const latest: Known<Ref[]> = new Map()
export const readLatest = (repo: string) => remember(latest, repo, () => ask({ what: "refs", repo, words: "" }), 1)
export const findRefs = (repo: string, words: string) => ask({ what: "refs", repo, words })
const templates: Known<Answers["templates"]> = new Map()
export const readTemplates = (repo: string) => remember(templates, repo, () => ask({ what: "templates", repo }))

// Learns what may be changed from here. Without an answer, no button shows up.
export function connect(by: Way) {
  way = by
  options.clear()
  latest.clear()
  templates.clear()
  const guest = by === "guest"
  const waiting = !!by && !guest
  put({ guest, waiting, me: "", picture: "", repos: new Map(), ...(!guest && store.asking?.what === "login" && { asking: null }) })
  if (!waiting) return
  let stopped = false
  let timer = 0
  const read = async () => {
    try {
      const [{ me, picture = "" }, repos] = await Promise.all([ask({ what: "me" }), ask({ what: "repos" })])
      if (stopped) return
      put({ waiting: false, me, picture, repos: new Map(repos.map((r) => [r.name, r.isPrivate])) })
      for (const job of readJobs()) if (job.by === by && job.mine === mineNow()) follow(job)
    } catch {
      if (!stopped) timer = window.setTimeout(read, 60_000)
    }
  }
  read()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

// A job is kept in this browser until it ends, so it goes on after a refresh.
// `mine` is the tag of the login that does it.
type Saved = Job & { by: Way; mine?: string; at: number }
const JOBS = "issues-jobs"
const MAX_TASKS = 300
// The PC and the server know a finished job for two days. An older one could run twice.
const JOB_MS = 12 * 3_600_000
function readJobs(): Saved[] {
  try {
    return JSON.parse(localStorage.getItem(JOBS) ?? "[]").filter((j: Saved) => Date.now() - j.at < JOB_MS)
  } catch {
    return []
  }
}
function keepJob(job: Saved, over = false) {
  const jobs = [...readJobs().filter((j) => j.id !== job.id), ...(over ? [] : [job])]
  try {
    if (jobs.length) localStorage.setItem(JOBS, JSON.stringify(jobs))
    else localStorage.removeItem(JOBS)
  } catch {
    // No room. The job runs all the same, as long as the page is open.
  }
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

// The PC or the server goes on without this page. Sending the job again only asks how far it is.
async function runThere(job: Saved, onStep: () => void) {
  let unclear = 0
  while (job.results.length < job.tasks.length) {
    const res = await post({ id: job.id, tasks: job.tasks }, job.mine)
    const body = res?.ok ? await res.json().catch(() => null) : null
    if (body?.results) {
      job.results = body.results
      unclear = 0
      onStep()
      continue
    }
    if (res && ([400, 401, 403, 409, 413].includes(res.status) || (res.status === 503 && !unclear && !job.results.length))) throw new Error(why(res.status))
    if (++unclear > 8) throw new Error("No answer, so it may have happened or not. Look before you try again.")
    await sleep(unclear * 1_000)
  }
}
// One tab at a time, so that two of them never do the same job.
async function runHere(job: Saved, isNew: boolean, onStep: () => void) {
  const go = async () => {
    const kept = readJobs().find((j) => j.id === job.id)
    if (!kept && !isNew) return
    Object.assign(job, kept)
    await work(job, withToken().write, () => {
      keepJob(job)
      onStep()
    })
  }
  await (navigator.locks ? navigator.locks.request(JOBS, go) : go())
}

const running = new Set<string>()
async function follow(job: Saved, isNew = false): Promise<Result[]> {
  if (running.has(job.id)) return []
  running.add(job.id)
  const step = () => job.tasks.length > 1 && say(`${job.results.length} of ${job.tasks.length} done`, { busy: true })
  let broken = ""
  step()
  try {
    await (job.by === "token" ? runHere(job, isNew, step) : runThere(job, step))
  } catch (e) {
    broken = (e as Error).message
  }
  running.delete(job.id)
  keepJob(job, true)
  const results = job.tasks.map((_, i) => job.results[i] ?? { error: broken })

  const edits = new Map(store.edits)
  const turns = new Map(store.turns)
  const failed = new Set<string>()
  job.tasks.forEach((t, i) => {
    if (!("number" in t)) return
    const key = keyOf(t)
    turns.set(key, (turns.get(key) ?? 0) + 1)
    if (results[i].error) failed.add(key)
    const edit = edits.get(key)
    if (edit && !failed.has(key)) edits.set(key, { ...edit, done: Date.now() })
  })
  // What did not happen must not stay on screen.
  for (const key of failed) edits.delete(key)
  // A label has a new name in many issues at once. They are the ones that changed with this job.
  if (job.tasks[0].do === "renameLabel")
    for (const [key, edit] of edits) {
      if (edit.since !== job.at) continue
      turns.set(key, (turns.get(key) ?? 0) + 1)
      if (results[0].error) edits.delete(key)
      else edits.set(key, { ...edit, done: Date.now() })
    }
  put({ edits, turns })
  const errors = results.filter((r) => r.error)
  if (errors.length) say(results.length > 1 ? `${errors.length} of ${results.length} failed. ${errors[0].error}` : errors[0].error!, { bad: true })
  else if (!isNew) say("Everything is done")
  return results
}

// Resolves to null when something failed. The note on screen says what.
async function start(tasks: Task[], edits: [Issue, Edit][] = []) {
  if (!tasks.length) return []
  if (askLogin()) return null
  if (!way) {
    say("Nothing can be changed from here", { bad: true })
    return null
  }
  if (tasks.length > MAX_TASKS) {
    say(`Up to ${MAX_TASKS} changes at once`, { bad: true })
    return null
  }
  const now = Date.now()
  const job: Saved = { id: crypto.randomUUID(), by: way, mine: mineNow(), at: now, tasks, results: [] }
  keepJob(job)
  const all = new Map(store.edits)
  for (const [issue, edit] of edits) all.set(keyOf(issue), { ...all.get(keyOf(issue)), ...edit, since: now, done: 0 })
  put({ edits: all })
  return follow(job, true)
}
const isFine = (results: Result[] | null) => !!results && !results.some((r) => r.error)
const atOf = ({ repo, number }: Target) => ({ repo, number })
const many = (n: number, one: string) => (n === 1 ? one : `${one} ${n} issues`)

export async function closeIssues(issues: Issue[], reason: Reason, { of, comment }: { of?: number; comment?: string } = {}) {
  const open = issues.filter((i) => i.state === "OPEN")
  const tasks = open.flatMap((i): Task[] => [...(comment ? [{ do: "comment" as const, ...atOf(i), body: comment }] : []), { do: "close", ...atOf(i), reason, ...(of && { of }) }])
  const results = await start(tasks, open.map((i) => [i, { state: "CLOSED" }]))
  if (!results) return false
  if (comment) open.forEach((i, n) => !results[n * 2].error && setDraft(keyOf(i), ""))
  if (isFine(results)) say(many(open.length, "Closed"), {
      undo: () => {
        put({ note: null })
        reopenIssues(open.map((i) => ({ ...i, state: "CLOSED" })))
      },
    })
  return isFine(results)
}
export async function reopenIssues(issues: Issue[], comment?: string) {
  const closed = issues.filter((i) => i.state === "CLOSED")
  const tasks = closed.flatMap((i): Task[] => [...(comment ? [{ do: "comment" as const, ...atOf(i), body: comment }] : []), { do: "reopen", ...atOf(i) }])
  const results = await start(tasks, closed.map((i) => [i, { state: "OPEN" }]))
  if (!results) return false
  if (comment) closed.forEach((i, n) => !results[n * 2].error && setDraft(keyOf(i), ""))
  if (isFine(results)) say(many(closed.length, "Reopened"))
  return isFine(results)
}

async function simple(task: Task, done: string, edits?: [Issue, Edit][]) {
  const fine = isFine(await start([task], edits))
  if (fine) say(done)
  return fine
}
export async function addComment(issue: Target, body: string) {
  const fine = await simple({ do: "comment", ...atOf(issue), body }, "Comment added")
  if (fine) setDraft(keyOf(issue), "")
  return fine
}
export const editComment = (issue: Target, comment: number, body: string) => simple({ do: "editComment", ...atOf(issue), comment, body }, "Comment saved")
/** `was` is the text that was changed. Somebody else's newer text stays, and the note says so. */
export const setBody = (issue: Target, was: string, body: string) => simple({ do: "body", ...atOf(issue), body, mark: markOf(was) }, "Text saved")
export const deleteComment = (issue: Target, comment: number) => simple({ do: "deleteComment", ...atOf(issue), comment }, "Comment deleted")
const undoOf = (run: () => unknown) => ({
  undo: () => {
    put({ note: null })
    run()
  },
})
export async function setTitle(issue: Issue, title: string) {
  const fine = isFine(await start([{ do: "title", ...atOf(issue), title }], [[issue, { title }]]))
  if (fine) say("Title saved", undoOf(() => setTitle({ ...issue, title }, issue.title)))
  return fine
}
/** `issues` are all that are on this page, so that they show the new name at once. `then` runs after it and after its undo. */
export async function renameLabel(repo: string, from: string, to: string, issues: Issue[], then: (from: string, to: string) => void) {
  const renamed = issues.flatMap((i) => (i.repo === repo && i.labels?.some((l) => l.name === from) ? [{ ...i, labels: i.labels.map((l) => (l.name === from ? { ...l, name: to } : l)) }] : []))
  const fine = isFine(await start([{ do: "renameLabel", repo, from, to }], renamed.map((i) => [i, { labels: i.labels }])))
  options.delete(repo)
  if (!fine) return false
  then(from, to)
  say("Label renamed", undoOf(() => renameLabel(repo, to, from, renamed, then)))
  return true
}
export const rerun = (repo: string, run: number) => simple({ do: "rerun", repo, run }, "Started again")

export async function setLabels(issues: Issue[], add: Tag[], remove: string[]) {
  const names = add.map((l) => l.name)
  const fine = isFine(
    await start(
      issues.map((i) => ({ do: "labels", ...atOf(i), add: names, remove })),
      issues.map((i) => [i, { labels: [...(i.labels ?? []).filter((l) => !remove.includes(l.name) && !names.includes(l.name)), ...add] }]),
    ),
  )
  if (fine) say("Labels saved")
  return fine
}
export async function setPeople(issues: Issue[], add: string[], remove: string[]) {
  const fine = isFine(
    await start(
      issues.map((i) => ({ do: "people", ...atOf(i), add, remove })),
      issues.map((i) => [i, { people: [...new Set([...(i.people ?? []), ...add])].filter((p) => !remove.includes(p)) }]),
    ),
  )
  if (fine) say("Assignees saved")
  return fine
}
export async function createIssue(issue: { repo: string; title: string; body: string; labels: string[]; people: string[] }) {
  const results = await start([{ do: "create", ...issue }])
  const number = results?.[0].number
  if (number) say(`Created ${short(issue.repo)} #${number}`)
  return number
}

// The lists as they will be once they know the changes.
export function withEdits(state: State, edits: Store["edits"]): State {
  if (!edits.size) return state
  const change = (i: Issue): Issue => {
    const edit = edits.get(keyOf(i))
    if (!edit) return i
    const next = { ...i, title: edit.title ?? i.title, labels: edit.labels ?? i.labels, people: edit.people ?? i.people }
    if (!edit.state || edit.state === i.state) return next
    const isClosed = edit.state === "CLOSED"
    return { ...next, state: edit.state, what: isClosed ? "closed" : "updated", closedAt: isClosed ? new Date(edit.since).toISOString() : null }
  }
  const updates = state.updates.map(change)
  const closed = state.closed.map(change).filter((i) => i.state === "CLOSED")
  const has = new Set(closed.map(keyOf))
  const added = updates.filter((i) => i.state === "CLOSED" && edits.get(keyOf(i))?.state && !has.has(keyOf(i)))
  // Repo -> how many were closed and opened again.
  const moved = new Map<string, { closed: number; reopened: number }>()
  for (const i of new Map([...state.closed, ...(state.rest ?? []), ...state.updates].map((i) => [keyOf(i), i])).values()) {
    const to = edits.get(keyOf(i))?.state
    if (!to || to === i.state) continue
    const sum = moved.get(i.repo) ?? { closed: 0, reopened: 0 }
    sum[to === "CLOSED" ? "closed" : "reopened"]++
    moved.set(i.repo, sum)
  }
  const shift = <T extends { open: number; closed: number }>(at: T, sums: { closed: number; reopened: number }[]): T =>
    sums.reduce((to, s) => ({ ...to, open: Math.max(0, to.open - s.closed + s.reopened), closed: to.closed + s.closed }), at)
  return {
    ...state,
    updates,
    rest: state.rest?.map(change),
    closed: [...added, ...closed],
    repos: state.repos.map((r) => (moved.has(r.name) ? shift(r, [moved.get(r.name)!]) : r)),
    total: state.total && shift(state.total, [...moved.values()]),
  }
}

const listOf = (names: string[] | undefined) => [...(names ?? [])].sort().join("\n")
const fits = (i: Issue, e: Edit) =>
  (!e.state || e.state === i.state) && (!e.title || e.title === i.title) && (!e.labels || listOf(e.labels.map((l) => l.name)) === listOf(i.labels?.map((l) => l.name))) && (!e.people || listOf(e.people) === listOf(i.people))

// Forgets the changes that the lists know by now. The first seconds do not count: an older list may still arrive.
export function pruneEdits(state: State | null) {
  if (!store.edits.size) return
  const listed = new Map([...(state?.closed ?? []), ...(state?.rest ?? []), ...(state?.updates ?? [])].map((i) => [keyOf(i), i]))
  const left = [...store.edits].filter(([key, edit]) => {
    const age = Date.now() - edit.done
    if (!edit.done || age < 15_000) return true
    const i = listed.get(key)
    return !!i && !fits(i, edit) && age < 120_000
  })
  if (left.length < store.edits.size) put({ edits: new Map(left) })
}
