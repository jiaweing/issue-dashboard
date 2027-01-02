import { useCallback, useEffect, useRef, useState } from "react"
import { ago, type Answer, type Detail, type Issue, type State, type Target } from "@/lib/issues"
import { GitHubError, isKnown, readAccounts, readIssue } from "@/lib/github"
import { tagNow } from "@/lib/login"
import { useSettings } from "@/lib/settings"
import { type Row, rowsOf } from "@/lib/stats"

// A board is the site's own feed (""), or GitHub names joined by "+", which the browser reads by itself.
const LAST = "issues-last"
const OWN_MS = 10_000
const VISITOR_MS = 30_000
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "short" })

export const freshKey = (i: Issue, closed?: boolean) => (closed ? `closed ${i.url} ${i.closedAt}` : `${i.url} ${i.updatedAt}`)
const keysIn = (state: State) =>
  new Set([...state.repos.map((r) => `${r.name} ${r.open}`), ...state.updates.map((i) => freshKey(i)), ...state.closed.map((i) => freshKey(i, true))])

// Each board keeps its last numbers, so going from one to another shows something at once.
type Last = { board: string; v: string; state: State; at?: number }
function saveLast(last: Last) {
  const save = () => localStorage.setItem(`${LAST}:${last.board}`, JSON.stringify(last))
  try {
    save()
  } catch {
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith(LAST)) localStorage.removeItem(key)
      save()
    } catch {
      // Too much for this browser. The next start is slower, nothing else.
    }
  }
}
function readLast(board: string): Last | null {
  try {
    const last = JSON.parse(localStorage.getItem(`${LAST}:${board}`) ?? "null")
    return last?.board === board && last.state?.repos ? last : null
  } catch {
    return null
  }
}

// This site may have no feed: then every page is the page itself, not numbers.
class NoFeed extends Error {}

async function unlock() {
  const key = /^#key=(.+)$/.exec(location.hash)?.[1]
  if (!key) return
  history.replaceState(history.state, "", location.pathname)
  await fetch("/api/unlock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) })
}

async function readFeed(v: string): Promise<Answer> {
  const res = await fetch(`/api/state?v=${encodeURIComponent(v)}`, { signal: AbortSignal.timeout(15_000) })
  if (res.status === 404 || res.headers.get("content-type")?.includes("text/html")) throw new NoFeed()
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

// `login` is the tag of who is logged in. Another one starts again, so that nothing of the last one is shown or kept.
export function useIssues(board: string, login: string) {
  const { speed, stay } = useSettings()
  const [last, setLast] = useState<Last | null>(() => readLast(board))
  const [answer, setAnswer] = useState<Omit<Answer, "state" | "v"> | null>(null)
  const [fresh, setFresh] = useState<ReadonlyMap<string, number>>(new Map())
  const [offline, setOffline] = useState(false)
  const [limited, setLimited] = useState(false)
  const [hasFeed, setHasFeed] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [, tick] = useState(0)
  const shownSince = useRef(Date.now())
  const look = useRef<() => Promise<void>>(async () => {})
  const settings = useRef({ speed, stay })
  settings.current = { speed, stay }

  // Another board starts with what it showed last time.
  const now = `${login} ${board}`
  const [of, setOf] = useState(now)
  if (of !== now) {
    setOf(now)
    setLast(readLast(board))
    setAnswer(null)
    setFresh(new Map())
    setOffline(false)
    setLimited(false)
  }

  useEffect(() => {
    let timer = 0
    let stopped = false
    let running: Promise<void> | null = null
    let closedUntil = 0
    const saved = readLast(board)
    let version = saved?.v ?? ""
    let known = saved && keysIn(saved.state)
    const readNames = board ? readAccounts(board.split("+"), saved?.state ?? null, saved?.at) : null

    function showPart(state: State) {
      if (!stopped && tagNow() === login) setLast({ board, v: "", state })
    }
    async function read() {
      closedUntil = 0
      try {
        const next: Answer = readNames ? { at: new Date().toISOString(), error: null, v: "", state: await readNames(known ? undefined : showPart) } : await readFeed(version)
        if (stopped || tagNow() !== login) return
        setAnswer(next)
        setOffline(false)
        setLimited(false)
        setHasFeed(true)
        if (next.state) {
          const { state } = next
          const keys = keysIn(state)
          const before = known
          if (before) {
            const now = Date.now()
            const keep = Number(settings.current.stay) * 1000
            setFresh((old) => new Map([...[...old].filter(([, at]) => !keep || now - at < keep), ...[...keys].filter((k) => !before.has(k)).map((k): [string, number] => [k, now])]))
          }
          known = keys
          version = next.v
          const now = { board, v: version, state, at: Date.now() }
          setLast(now)
          saveLast(now)
        }
      } catch (e) {
        if (stopped) return
        if (e instanceof GitHubError) closedUntil = e.until ?? 0
        setLimited(!!closedUntil)
        if (e instanceof NoFeed) setHasFeed(false)
        else if (e instanceof GitHubError && e.kind !== "down") setAnswer((a) => ({ at: a?.at ?? null, error: e.message }))
        else setOffline(true)
      }
    }
    function plan() {
      clearTimeout(timer)
      const wanted = Number(settings.current.speed) * 1000
      const least = readNames ? (isKnown() ? OWN_MS : VISITOR_MS) : version.endsWith("-public") ? VISITOR_MS : OWN_MS
      if (closedUntil) return void (timer = window.setTimeout(ask, Math.max(1_000, closedUntil - Date.now() + 1_000)))
      // By hand still keeps the "ago" times right.
      timer = window.setTimeout(wanted ? ask : () => (tick((n) => n + 1), plan()), wanted ? Math.max(wanted, least) : 30_000)
    }
    function ask() {
      clearTimeout(timer)
      if (stopped || document.hidden) return Promise.resolve()
      running ??= read().finally(() => {
        running = null
        if (stopped) return
        tick((n) => n + 1)
        plan()
      })
      return running
    }
    look.current = ask
    const onShow = () => {
      if (document.hidden) return
      shownSince.current = Date.now()
      if (settings.current.speed === "0") plan()
      else ask()
    }
    const onOnline = () => void ask()
    document.addEventListener("visibilitychange", onShow)
    window.addEventListener("online", onOnline)
    unlock()
      .catch(() => {})
      .then(() => {
        // Numbers from a moment ago are good enough, and GitHub counts every question.
        if (!readNames || stopped || Date.now() - (saved?.at ?? 0) > VISITOR_MS) return ask()
        setAnswer({ at: new Date(saved!.at!).toISOString(), error: null })
        plan()
      })
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onShow)
      window.removeEventListener("online", onOnline)
    }
  }, [board, login])

  // A faster choice starts now, not after the old wait.
  useEffect(() => void look.current(), [speed])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    // Long enough to be seen.
    await Promise.all([look.current(), new Promise((done) => setTimeout(done, 400))])
    setRefreshing(false)
  }, [])
  const clearFresh = useCallback((key?: string) => setFresh((old) => (key === undefined ? new Map() : old.has(key) ? new Map([...old].filter(([k]) => k !== key)) : old)), [])

  const wait = Math.max(Number(speed) * 1000, VISITOR_MS)
  const late = !answer?.at || Date.now() - Date.parse(answer.at) > 45_000 + wait
  const justOpened = Date.now() - shownSince.current < 45_000
  // Why the numbers are old, in the reader's own clock.
  const why = answer?.error?.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/, (iso) => clock.format(new Date(iso)))
  const status: { text: string; bad: boolean; why?: string } = refreshing
    ? { text: "Updating", bad: false }
    : offline
      ? { text: "No connection", bad: true, why: "This page can't reach its server. It keeps trying by itself." }
      : limited
        ? { text: "GitHub limit", bad: false, why: `${why}. The page goes on by itself then.` }
        : !answer
          ? { text: "Connecting", bad: false }
          : answer.error
            ? { text: board ? answer.error : /limit/.test(answer.error) ? "GitHub limit" : "GitHub is not answering", bad: true, why: `${why}. It keeps trying by itself.` }
            : speed === "0" && answer.at
              ? { text: `${ago(answer.at)}${ago(answer.at) === "now" ? "" : " ago"}`, bad: false }
              : late
                ? justOpened
                  ? { text: "Updating", bad: false }
                  : { text: answer.at ? `${ago(answer.at)} ago` : "No data yet", bad: true, why: "The computer that reads GitHub for this page has stopped sending numbers. Refreshing can't fix that. The page goes on by itself when the computer is back." }
                : { text: "Live", bad: false }
  // Whether this device may see everything on the site's own feed. Only then may it change something too.
  const isMine = !board && hasFeed && !!last?.v && !last.v.endsWith("-public")
  return { state: last?.state ?? null, isMine, fresh, clearFresh, status, error: answer?.error ?? null, phone: answer?.phone, h: answer ? (answer.h ?? "") : undefined, hasFeed, refresh }
}

// The stats follow every minute. For the lists it only brings what has been quiet for long.
export const HISTORY_MS = { stats: 60_000, lists: 10 * 60_000 }
let past: { h: string; rows: Row[] } | null = null
let readAt = 0

// Every issue of the feed. Half a megabyte, so it is read only while something on screen needs it, and not more often than `every`.
export function useHistory(h: string | undefined, on: boolean, every: number) {
  const [rows, setRows] = useState(past?.rows ?? null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!h || !on || past?.h === h) return
    const timer = setTimeout(
      async () => {
        readAt = Date.now()
        try {
          const res = await fetch("/api/history", { signal: AbortSignal.timeout(30_000) })
          if (!res.ok) throw new Error(String(res.status))
          past = { h, rows: rowsOf(await res.json()) }
          setRows(past.rows)
          setTries(0)
        } catch {
          setTries((n) => n + 1)
        }
      },
      Math.max(0, readAt + every - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [h, on, every, tries])
  return { rows, failed: tries > 0 }
}

// The site knows the private repos of its owner. Everything else comes from GitHub.
export async function readDetail(target: Target, more: { at?: string; before?: string }, board: string, signal?: AbortSignal): Promise<Detail> {
  const fromGitHub = () =>
    readIssue(target, more.before, signal).catch((e) => {
      throw new Error(e instanceof GitHubError && e.kind === "name" ? "This issue is not available here." : e instanceof GitHubError ? `${e.message}.` : "The issue could not be loaded.")
    })
  if (board || /^\d+$/.test(more.before ?? "")) return fromGitHub()
  const query = new URLSearchParams({ repo: target.repo, number: String(target.number), ...more })
  const limit = AbortSignal.timeout(30_000)
  const res = await fetch(`/api/issue?${query}`, { signal: signal ? AbortSignal.any([signal, limit]) : limit }).catch(() => null)
  if (res?.ok && res.headers.get("content-type")?.includes("json")) return res.json()
  if (signal?.aborted || more.before) throw new Error("The issue could not be loaded.")
  return fromGitHub()
}
