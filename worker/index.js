// Keeps the newest numbers that the PC sends, and serves them to the page.
// They are about public repos only, and nothing here changes anything on GitHub.
// One issue with its comments is asked from the PC over a socket that the PC keeps open.
// Somebody who logs in with GitHub reads and changes what their own account may, see login.js.
// Their rules are kept too, see rules.js.
import { DurableObject } from "cloudflare:workers"
import { check } from "../actions.mjs"
import { QUERIES } from "../queries.mjs"
import { canLogin, finishLogin, keepCookie, Login, logout, mayRead, passOn, same, startLogin, visitorOf } from "./login.js"
import { isBoard, readRules, Rules, rulesOf } from "./rules.js"

export { Login, Rules }

const WATCH_MS = 45_000
const KEEP_MS = 60_000
const ANSWER_MS = 20_000
const PUBLIC_PER_MINUTE = 40
const MAX_BODY = 900_000

export class Board extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.seen = 0
    this.kept = new Map() // one issue -> { until, answer }
    this.waiting = new Map() // question id -> resolve
    this.asked = [] // times of questions from visitors
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))
    ctx.blockConcurrencyWhile(async () => {
      this.meta = (await ctx.storage.get("meta")) ?? { at: null, error: null, v: "" }
      this.open = (await ctx.storage.get("open")) ?? null
      // Every public issue in short, for the stats: { v, text }.
      this.past = await ctx.storage.get("past open")
      this.learn(this.open ? JSON.parse(this.open).repos : [])
      // Earlier versions kept more than public repos here.
      await ctx.storage.delete(["full", "past all"])
    })
  }

  learn(repos) {
    this.listed = new Set(repos.map((r) => r.name))
  }

  async push({ idle, at, error, v, state }) {
    if (!idle) {
      if (state) {
        const repos = state.repos.filter((r) => r.isPrivate === false)
        this.learn(repos)
        const shown = (list) => list.filter((i) => this.listed.has(i.repo))
        this.open = JSON.stringify({
          repos,
          updates: shown(state.updates),
          closed: shown(state.closed),
        })
        this.meta = { at, error, v }
        await this.ctx.storage.put({ open: this.open, meta: this.meta })
      } else {
        // Same numbers as before: only the time moves. Without the right numbers, ask for them.
        if (v !== this.meta.v) return { watching: this.watching(), need: true, h: this.versions() }
        this.meta = { at, error, v }
        await this.ctx.storage.put("meta", this.meta)
      }
    }
    return { watching: this.watching(), need: false, h: this.versions() }
  }

  versions() {
    return { open: this.past?.v }
  }

  async keepPast(v, text) {
    this.past = { v, text }
    await this.ctx.storage.put("past open", this.past)
  }

  readPast() {
    return this.past?.text
  }

  watching() {
    return Date.now() - this.seen < WATCH_MS
  }

  read(known) {
    this.seen = Date.now()
    const v = `${this.meta.v}-public`
    const head = JSON.stringify({ at: this.meta.at, error: this.meta.error, v, h: this.past?.v })
    return known === v || !this.open ? head : `${head.slice(0, -1)},"state":${this.open}}`
  }

  // Only public repos are on the list.
  async issue(repo, number, before, at) {
    if (!this.listed.has(repo)) return { status: 404 }

    const now = Date.now()
    for (const [key, entry] of this.kept) if (entry.until < now) this.kept.delete(key)
    const key = [repo, number, before, at].join(" ")
    const kept = this.kept.get(key)
    if (kept) return kept.answer

    this.asked = this.asked.filter((t) => now - t < 60_000)
    if (this.asked.length >= PUBLIC_PER_MINUTE) return { status: 429 }
    this.asked.push(now)
    const answer = this.ask({ repo, number, before })
    this.kept.set(key, { until: now + KEEP_MS, answer })
    const result = await answer
    if (result.status !== 200) this.kept.delete(key)
    return result
  }

  ask(question) {
    const pc = this.ctx.getWebSockets().filter((s) => s.readyState === WebSocket.OPEN).at(-1)
    if (!pc) return Promise.resolve({ status: 503 })
    const id = crypto.randomUUID()
    return new Promise((resolve) => {
      const done = (answer) => {
        clearTimeout(timer)
        this.waiting.delete(id)
        resolve(answer)
      }
      const timer = setTimeout(() => done({ status: 504 }), ANSWER_MS)
      this.waiting.set(id, done)
      pc.send(JSON.stringify({ id, ...question }))
    })
  }

  // The PC connects here. The caller already checked its key.
  fetch() {
    const { 0: client, 1: server } = new WebSocketPair()
    for (const old of this.ctx.getWebSockets()) old.close(1000, "replaced")
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(_, text) {
    const { id, status, body } = JSON.parse(text)
    this.waiting.get(id)?.({ status, body })
  }
}

const json = (body, init = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    ...init,
    headers: withDefaults(init.headers),
  })
function withDefaults(more) {
  const headers = new Headers(more)
  for (const [name, value] of Object.entries({ "content-type": "application/json", "cache-control": "private, no-store", "x-robots-tag": "noindex" })) if (!headers.has(name)) headers.set(name, value)
  return headers
}

// GitHub does not say whether a login still counts. Nobody gets a smaller answer for that, only a later one.
class Away extends Error {}

// What a page sent to be changed on GitHub: { wanted }, or the status that turns it down.
async function readWanted(req) {
  if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return { status: 415 }
  const text = await req.text()
  if (text.length > MAX_BODY) return { status: 413 }
  try {
    const wanted = check(JSON.parse(text))
    return wanted ? { wanted } : { status: 400 }
  } catch {
    return { status: 400 }
  }
}

export default {
  fetch: (req, env) =>
    answer(req, env).catch((e) => {
      if (e instanceof Away) return json({ ok: false }, { status: 503 })
      throw e
    }),
}

async function answer(req, env) {
  const url = new URL(req.url)
  const board = env.BOARD.get(env.BOARD.idFromName("main"))
  const isOurs = req.headers.get("origin") === url.origin
  const visitor = async () => {
    const found = await visitorOf(req, env)
    if (found.away) throw new Away()
    return found
  }
  const isOwner = (user) => !!env.OWNER_ID && String(user?.id) === env.OWNER_ID
  const isPc = async () => !!env.PUSH_KEY && same(req.headers.get("authorization") ?? "", `Bearer ${env.PUSH_KEY}`)

  if (url.pathname === "/api/state" && req.method === "GET") {
    return json(await board.read(url.searchParams.get("v")))
  }
  if (url.pathname === "/api/issue" && req.method === "GET") {
    const [repo, number, before, at] = ["repo", "number", "before", "at"].map((k) => url.searchParams.get(k) ?? "")
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[1-9]\d{0,8}$/.test(number) || !/^[\w=+/:-]{0,200}$/.test(before) || !/^[\dTZ:.-]{0,30}$/.test(at)) {
      return json({ ok: false }, { status: 400 })
    }
    const answer = await board.issue(repo, Number(number), before, at)
    return answer.status === 200 ? json(answer.body) : json({ ok: false }, { status: answer.status })
  }
  if (url.pathname === "/api/rules" && (req.method === "GET" || req.method === "PUT")) {
    if (req.method === "PUT" && !isOurs) return json({ ok: false }, { status: 403 })
    const name = (url.searchParams.get("board") ?? "").toLowerCase()
    if (!isBoard(name)) return json({ ok: false }, { status: 400 })
    const { user } = await visitor()
    if (!user) return json({ ok: false }, { status: 401 })
    // The page still belongs to an earlier login of this browser.
    if (req.headers.get("x-login") !== user.tag) return json({ ok: false }, { status: 409 })
    const isOwn = !name && isOwner(user)
    const store = rulesOf(env, isOwn ? null : user)
    const login = isOwn ? "" : user.tag
    const of = isOwn ? "own" : String(user.id)
    if (req.method === "GET") return json({ of, ok: true, ...(await store.read(name, login)) })
    const { sent, status: refused } = await readRules(req)
    if (!sent) return json({ ok: false }, { status: refused })
    const kept = await store.write(name, login, sent)
    return kept ? json({ of, ...kept }, { status: kept.ok ? 200 : 412 }) : json({ ok: false }, { status: 507 })
  }

  if (canLogin(env)) {
    if (url.pathname === "/api/login" && req.method === "GET") return startLogin(req, env)
    if (url.pathname === "/api/login/done" && req.method === "GET") return finishLogin(req, env)
    if (url.pathname === "/api/me" && req.method === "GET") {
      const { user } = await visitor()
      const me = user && { tag: user.tag, login: user.login, picture: user.picture, accounts: user.accounts, owner: isOwner(user) }
      const manage = env.GITHUB_APP ? `https://github.com/apps/${env.GITHUB_APP}/installations/new` : ""
      return json({ can: true, me: me ?? null, manage }, me && { headers: { "set-cookie": keepCookie(req) } })
    }
    if (url.pathname === "/api/my/do" && req.method === "POST") {
      if (!isOurs) return json({ ok: false }, { status: 403 })
      const { user, session } = await visitor()
      if (!user) return json({ ok: false }, { status: 401 })
      // The page still belongs to an earlier login of this browser.
      if (req.headers.get("x-login") !== user.tag) return json({ ok: false }, { status: 409 })
      const { wanted, status: refused } = await readWanted(req)
      if (!wanted) return json({ ok: false }, { status: refused })
      const { status, body } = await session.act(wanted)
      return json(body ?? { ok: false }, { status })
    }
    if (url.pathname.startsWith("/api/github/")) {
      const path = url.pathname.slice("/api/github".length)
      const asks = path === "/graphql" && req.method === "POST"
      if (asks ? !isOurs : !(req.method === "GET" && mayRead(path))) return json({ ok: false }, { status: 403 })
      let body
      if (asks) {
        const { query, variables } = await req.json().catch(() => ({}))
        if (!QUERIES.includes(query)) return json({ ok: false }, { status: 403 })
        body = JSON.stringify({ query, variables })
      }
      return passOn(path + url.search, visitor, { accept: req.headers.get("accept"), body })
    }
  }
  // Also where nobody can log in: this device forgets the private link.
  if (url.pathname === "/api/logout" && req.method === "POST") {
    if (!isOurs) return json({ ok: false }, { status: 403 })
    const headers = new Headers({ "set-cookie": "view=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict" })
    headers.append("set-cookie", await logout(req, env))
    return json({ ok: true }, { headers })
  }
  if (url.pathname === "/api/push" && req.method === "POST") {
    if (!(await isPc())) return json({ ok: false }, { status: 401 })
    return json(await board.push(await req.json()))
  }
  if (url.pathname === "/api/history" && req.method === "GET") {
    const text = await board.readPast()
    return text ? json(text) : json({ ok: false }, { status: 404 })
  }
  if (url.pathname === "/api/history" && req.method === "PUT") {
    if (!(await isPc())) return json({ ok: false }, { status: 401 })
    const v = url.searchParams.get("v")
    if (url.searchParams.get("for") !== "open" || !/^[\da-f]{16}$/.test(v ?? "")) return json({ ok: false }, { status: 400 })
    // Reading the text here would cost more time than a free Worker has. The PC knows public repos only.
    await board.keepPast(v, await req.text())
    return json({ ok: true })
  }
  if (url.pathname === "/api/live") {
    if (!(await isPc())) return json({ ok: false }, { status: 401 })
    if (req.headers.get("upgrade") !== "websocket") return json({ ok: false }, { status: 426 })
    return board.fetch(req)
  }
  if (url.pathname.startsWith("/api/")) return json({ ok: false }, { status: 404 })
  return env.ASSETS.fetch(req)
}
