import { COMMENTS, REPOS } from "../../queries.mjs"
import type { Detail, Issue, Repo, State, Tag, Target } from "@/lib/issues"
import { canLogin, isLoggedIn, recheck, tagNow } from "@/lib/login"

// Reads any account from GitHub, in the browser of the visitor. Only for somebody who is logged in, the questions go through
// our server, which adds the login. Without a login or a token GitHub allows 60 questions an hour and 10 searches a minute, so the slow parts are asked rarely.

const API = "https://api.github.com"
const TOKEN = "issues-token"
const SNIPPET = 240
export const readToken = () => localStorage.getItem(TOKEN) ?? ""
export function saveToken(token: string) {
  if (token === readToken()) return
  // What the last token could see, and what it was still changing, does not go on with the next one.
  for (const key of Object.keys(localStorage)) if (key.startsWith("issues-last")) localStorage.removeItem(key)
  localStorage.removeItem("issues-jobs")
  if (token) localStorage.setItem(TOKEN, token)
  else localStorage.removeItem(TOKEN)
}

// Whether GitHub knows who asks. Then it answers far more often, and shows what that account may see.
export const isKnown = () => isLoggedIn() || !!readToken()

export class GitHubError extends Error {
  constructor(
    readonly kind: "limit" | "token" | "name" | "down",
    text: string,
    readonly until?: number,
  ) {
    super(text)
  }
}

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "short" })
let coreLeft = 60

type Ask = { accept?: string; cache?: RequestCache; signal?: AbortSignal; query?: string; variables?: unknown }
// biome-ignore lint/suspicious/noExplicitAny: GitHub's answers are read field by field.
async function ask(path: string, { accept = "application/vnd.github+json", cache, signal, query, variables }: Ask = {}): Promise<any> {
  const mine = isLoggedIn()
  const token = mine ? "" : readToken()
  const limit = AbortSignal.timeout(20_000)
  let res: Response
  try {
    res = await fetch((mine ? "/api/github" : API) + path, {
      method: query ? "POST" : "GET",
      cache,
      headers: { accept, ...(token && { authorization: `Bearer ${token}` }), ...(mine && { "x-login": tagNow() }), ...(mine && query && { "content-type": "application/json" }) },
      body: query && JSON.stringify({ query, variables }),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    })
  } catch {
    throw new GitHubError("down", "No connection")
  }
  const left = res.headers.get("x-ratelimit-remaining")
  if (left && res.headers.get("x-ratelimit-resource") === "core") coreLeft = Number(left)
  if (res.ok) {
    const body = await res.json()
    if (query && !body.data) throw new GitHubError("down", "GitHub is not answering")
    return query ? body.data : body
  }
  // 409: another login is in use by now.
  if (mine && (res.status === 401 || res.status === 409)) {
    recheck()
    throw new GitHubError("token", res.status === 401 ? "You were logged out" : "Another login is in use now")
  }
  if (res.status === 401) throw new GitHubError("token", "GitHub refused the token")
  if (res.status === 429 || (res.status === 403 && (left === "0" || res.headers.has("retry-after")))) {
    const wait = Number(res.headers.get("retry-after")) * 1000
    const until = (wait ? Date.now() + wait : Number(res.headers.get("x-ratelimit-reset")) * 1000) || Date.now() + 60_000
    throw new GitHubError("limit", `GitHub's limit opens again ${until - Date.now() > 60_000 ? `at ${clock.format(until)}` : "within a minute"}`, until)
  }
  if (res.status === 404 || res.status === 422) throw new GitHubError("name", "Not found on GitHub")
  throw new GitHubError("down", "GitHub is not answering")
}

// What somebody types: names, @names or addresses, with any separator between them.
export function namesIn(text: string) {
  const names = text
    .split(/[\s,+]+/)
    .map((part) => part.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "").replace(/^@/, "").split("/")[0])
    .filter((name) => /^[a-z\d][a-z\d-]{0,38}$/i.test(name))
  return [...new Map(names.map((n) => [n.toLowerCase(), n])).values()].slice(0, 10)
}

// The names as GitHub writes them. Throws for a name that does not exist.
export const checkNames = (names: string[]) =>
  Promise.all(
    names.map(async (name) => {
      try {
        return (await ask(`/users/${name}`)).login as string
      } catch (e) {
        throw e instanceof GitHubError && e.kind === "name" ? new GitHubError("name", `There is no ${name} on GitHub`) : e
      }
    }),
  )

type Author = { login: string; avatar_url: string } | null
type Found = {
  node_id: string
  number: number
  title: string
  html_url: string
  repository_url: string
  state: "open" | "closed"
  user: Author
  labels: Tag[]
  assignees?: { login: string }[] | null
  comments: number
  created_at: string
  updated_at: string
  closed_at: string | null
}
type Comment = NonNullable<Issue["comment"]>

const pathIn = (url: string | undefined) => /^https:\/\/avatars\.githubusercontent\.com\/([\w/]+)/.exec(url ?? "")?.[1] ?? ""
const who = (author: Author) => ({ by: author?.login ?? "ghost", avatar: pathIn(author?.avatar_url) })
const near = (a: string | null, b: string) => !!a && Math.abs(Date.parse(a) - Date.parse(b)) < 5_000
const cut = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim() || "Attachment"
  return line.length > SNIPPET ? `${line.slice(0, SNIPPET)}…` : line
}
const tags = (labels: Tag[]) => labels.map((l) => ({ name: l.name, color: l.color }))
const logins = (people: Found["assignees"]) => (people ?? []).map((p) => p.login)
const repoOf = (found: Found) => found.repository_url.slice(`${API}/repos/`.length)

export function readAccounts(names: string[], last: State | null, lastAt = 0) {
  const search = (words: string, count = 100, page = 1, sort = "&sort=updated&order=desc") =>
    ask(`/search/issues?q=${encodeURIComponent(`${names.map((n) => `user:${n}`).join(" ")} ${words}`)}&per_page=${count}&page=${page}${sort}`) as Promise<{ total_count: number; items: Found[] }>

  let repos: Omit<Repo, "opened" | "closed" | "updatedAt">[] = []
  let inexact = false
  let behind = false
  let reposAt = 0
  let total: State["total"]
  let totalAt = 0
  const keep = () => (isKnown() ? 300_000 : 600_000)
  // A board that was open a moment ago goes on with its numbers, because GitHub counts every question.
  // Not with repos that only came from the issues, because the limit was reached before GitHub listed them. Those have no picture.
  if (last && Date.now() - lastAt < keep() && last.repos.some((r) => r.picture)) {
    repos = last.repos
    total = last.total
    reposAt = totalAt = lastAt
  }
  let newest = ""
  // Comments that the last visit already knew are not asked again.
  const comments = new Map<string, { at: string; comment: Comment | null }>()
  for (const i of [...(last?.updates ?? []), ...(last?.closed ?? [])]) if (i.comment !== undefined) comments.set(i.url, { at: i.updatedAt, comment: i.comment })

  async function readRepos() {
    const found: typeof repos = []
    if (isKnown()) {
      for (const login of names) {
        let after: string | null = null
        do {
          const { repositoryOwner } = await ask("/graphql", {
            query: REPOS,
            variables: { login, after },
          })
          const page = repositoryOwner?.repositories
          for (const r of page?.nodes ?? []) if (r?.hasIssuesEnabled) found.push({ name: r.nameWithOwner, url: r.url, picture: pathIn(r.owner.avatarUrl), isPrivate: r.isPrivate, open: r.issues.totalCount })
          after = page?.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
        } while (after)
      }
      inexact = false
    } else {
      const readNames = names.map(async (name) => {
        for (let page = 1; page <= 2; page++) {
          const list = await ask(`/users/${name}/repos?per_page=100&sort=updated&page=${page}`)
          for (const r of list) if (r.has_issues && !r.archived) found.push({ name: r.full_name, url: r.html_url, picture: pathIn(r.owner.avatar_url), isPrivate: r.private, open: r.open_issues_count })
          if (list.length < 100) break
        }
      })
      // GitHub counts pull requests as issues here, so they are taken off again. Three pages of them are enough to ask for.
      const readPulls = async () => {
        const first = await search("is:pr is:open")
        const pages = Math.min(3, Math.ceil(first.total_count / 100))
        const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => search("is:pr is:open", 100, i + 2)))
        return { all: first.total_count, pulls: [first, ...rest].flatMap((part) => part.items) }
      }
      // Searches have a limit of their own. The repos are still good without it, and the note says that pull requests are counted.
      const noPulls = (e: unknown) => {
        if (e instanceof GitHubError && e.kind === "limit") return { all: 1, pulls: [] as Found[] }
        throw e
      }
      const [{ all, pulls }] = await Promise.all([readPulls().catch(noPulls), ...readNames])
      inexact = all > pulls.length
      if (!inexact) for (const p of pulls) {
        const repo = found.find((r) => r.name === repoOf(p))
        if (repo) repo.open = Math.max(0, repo.open - 1)
      }
    }
    repos = found
    reposAt = Date.now()
    behind = false
  }

  // When GitHub has had enough, the lists go on and the numbers per repo follow as soon as it answers again.
  const tryRepos = () =>
    readRepos().catch((e) => {
      if (!(e instanceof GitHubError) || e.kind !== "limit") throw e
      if (!repos.length && last) repos = last.repos
      behind = true
      reposAt = Math.min(Date.now(), (e.until ?? Date.now()) - keep())
    })

  async function readTotal(since: string) {
    const count = (words: string) => search(words, 1, 1, "").then((r) => r.total_count)
    const [open, opened, closed] = await Promise.all([count("is:issue is:open"), count(`is:issue created:>=${since}`), count(`is:issue closed:>=${since}`)])
    total = { open, opened, closed }
    totalAt = Date.now()
  }

  async function readComments(found: Found[]) {
    const wanted = found.filter((i) => i.comments > 0 && comments.get(i.html_url)?.at !== i.updated_at)
    if (!wanted.length) return
    if (isKnown()) {
      for (let at = 0; at < wanted.length; at += 100) {
        const part = wanted.slice(at, at + 100)
        const { nodes } = await ask("/graphql", {
          query: COMMENTS,
          variables: { ids: part.map((i) => i.node_id) },
        })
        part.forEach((i, n) => {
          const c = nodes[n]?.comments?.nodes[0]
          comments.set(i.html_url, { at: i.updated_at, comment: c ? { ...who(c.author), at: c.createdAt, text: cut(c.bodyText) } : null })
        })
      }
      return
    }
    // One question brings the newest 100 comments of a repo, so the busiest repos go first.
    const perRepo = new Map<string, Found[]>()
    for (const i of wanted) perRepo.set(repoOf(i), [...(perRepo.get(repoOf(i)) ?? []), i])
    const busiest = [...perRepo].sort((a, b) => b[1].length - a[1].length).slice(0, 3)
    const readRepo = async ([repo, issues]: [string, Found[]]) => {
      // The rest is for the issues that somebody opens.
      if (coreLeft < 25) return
      const list = await ask(`/repos/${repo}/issues/comments?sort=created&direction=desc&per_page=100`, { accept: "application/vnd.github.text+json" })
      const first = new Map<number, Comment>()
      for (const c of list) {
        const number = Number(c.issue_url.split("/").pop())
        if (!first.has(number)) first.set(number, { ...who(c.user), at: c.created_at, text: cut(c.body_text ?? "") })
      }
      for (const i of issues) comments.set(i.html_url, { at: i.updated_at, comment: first.get(i.number) ?? comments.get(i.html_url)?.comment ?? null })
    }
    await Promise.all(busiest.map(readRepo))
  }

  // `show` gets what is there already during the first look at an account, which takes a while.
  return async function look(show?: (state: State) => void): Promise<State> {
    const known = isKnown()
    const midnight = new Date().setHours(0, 0, 0, 0)
    const since = `${new Date(midnight).toISOString().slice(0, 19)}Z`
    // First in line, so they still get through when GitHub's limit is nearly reached.
    const asked = Promise.all([search("is:issue"), search("is:issue is:closed")])
    const reading = reposAt ? null : tryRepos()
    // Who waits for it gets the error below.
    reading?.catch(() => {})
    const counting = Date.now() - totalAt > (known ? 60_000 : 120_000) ? readTotal(since).catch(() => {}) : null
    const [updated, closed] = await asked
    const change = `${updated.items[0]?.html_url} ${updated.items[0]?.state} ${updated.total_count}`
    const old = Date.now() - reposAt
    // The first look needs everything. Later ones go on with what there is.
    if (reading) {
      await counting
      if (show && !reposAt) show(build())
      await reading
      show?.(build())
    } else if (old > keep() || (change !== newest && old > 60_000 && (known || coreLeft > 20))) await tryRepos().catch(() => {})
    newest = change
    await counting
    await readComments([...new Map([...updated.items, ...closed.items].map((i) => [i.html_url, i])).values()]).catch(() => {})
    return build()

    function build(): State {
      const all = [...updated.items, ...closed.items]

      const toIssue = (i: Found): Issue => ({
        repo: repoOf(i),
        number: i.number,
        title: i.title,
        url: i.html_url,
        state: i.state === "open" ? "OPEN" : "CLOSED",
        what: i.state === "closed" && near(i.closed_at, i.updated_at) ? "closed" : near(i.created_at, i.updated_at) ? "opened" : "updated",
        createdAt: i.created_at,
        updatedAt: i.updated_at,
        closedAt: i.closed_at,
        ...who(i.user),
        labels: tags(i.labels),
        people: logins(i.assignees),
        comments: i.comments,
        comment: comments.get(i.html_url)?.comment ?? null,
      })
      const today = (time: string | null) => !!time && Date.parse(time) >= midnight
      const inRepo = (list: Found[], name: string) => list.filter((i) => repoOf(i) === name)
      const listed = new Set(repos.map((r) => r.name))
      const missing = [...new Set(all.map(repoOf))].filter((name) => !listed.has(name)).map((name) => ({ name, url: `https://github.com/${name}`, isPrivate: false, open: inRepo(updated.items, name).filter((i) => i.state === "open").length }))
      return {
        repos: [...repos, ...missing]
          .map((r) => {
            const own = inRepo(updated.items, r.name)
            return { ...r, updatedAt: own[0]?.updated_at ?? "", opened: own.filter((i) => today(i.created_at)).length, closed: inRepo(closed.items, r.name).filter((i) => today(i.closed_at)).length }
          })
          .filter((r) => r.open || r.updatedAt),
        updates: updated.items.map(toIssue),
        closed: closed.items.map(toIssue).sort((a, b) => b.closedAt!.localeCompare(a.closedAt!)),
        total,
        note: behind
          ? `GitHub answers only so many questions an hour, so the numbers per repo are behind. ${canLogin() ? "Logging in" : "A token"} solves that.`
          : inexact
            ? `The numbers per repo include pull requests. ${canLogin() ? "Logging in" : "A token"} makes them exact.`
            : undefined,
      }
    }
  }
}

const PAGE = 30

// One issue with its newest comments, or with the older page that `before` names.
export async function readIssue({ repo, number }: Target, before: string | undefined, signal?: AbortSignal): Promise<Detail> {
  // The browser would keep an answer for a minute, and a change from here would not show.
  const full: Ask = { accept: "application/vnd.github.full+json", cache: "no-cache", signal }
  const path = `/repos/${repo}/issues/${number}`
  const readPage = async (page: number): Promise<Detail["comments"]> =>
    (await ask(`${path}/comments?per_page=${PAGE}&page=${page}`, full)).map((c: { node_id: string; user: Author; created_at: string; html_url: string; body_html?: string }) => ({
      id: c.node_id,
      ...who(c.user),
      at: c.created_at,
      url: c.html_url,
      html: c.body_html ?? "",
    }))
  const olderThan = (page: number) => (page > 1 ? String(page - 1) : null)
  if (before) {
    const page = Number(before)
    return { title: "", url: "", state: "OPEN", by: "", createdAt: "", closedAt: null, html: "", labels: [], total: 0, before: olderThan(page), comments: await readPage(page) }
  }
  const issue = await ask(path, full)
  const page = Math.max(1, Math.ceil(issue.comments / PAGE))
  return {
    title: issue.title,
    url: issue.html_url,
    state: issue.state === "open" ? "OPEN" : "CLOSED",
    ...who(issue.user),
    createdAt: issue.created_at,
    closedAt: issue.closed_at,
    html: issue.body_html ?? "",
    labels: tags(issue.labels),
    people: logins(issue.assignees),
    total: issue.comments,
    before: olderThan(page),
    comments: issue.comments ? await readPage(page) : [],
  }
}
