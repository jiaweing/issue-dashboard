// Keeps the newest numbers that the PC sends, and serves them to the page.
// Visitors see public repos. A device that opened the private link once sees all of them.
// One issue with its comments is asked from the PC over a socket that the PC keeps open.
// Changes on GitHub go the same way, and only from a device that sees all repos.
// Somebody who logs in with GitHub reads and changes what their own account may, see login.js. The owner of the board sees all repos.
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
      this.full = (await ctx.storage.get("full")) ?? null
      this.open = (await ctx.storage.get("open")) ?? null
      // Every issue in short, for the stats: { v, text } for all repos and for public ones.
      this.past = { all: await ctx.storage.get("past all"), open: await ctx.storage.get("past open") }
      this.learn(this.full ? JSON.parse(this.full).repos : [])
    })
  }

  learn(repos) {
    this.isPrivate = new Map(repos.map((r) => [r.name, r.isPrivate]))
  }

  async push({ idle, at, error, v, state }) {
    if (!idle) {
      if (state) {
        this.learn(state.repos)
        const shown = (list) => list.filter((i) => this.isPrivate.get(i.repo) === false)
        this.full = JSON.stringify(state)
        this.open = JSON.stringify({
          repos: state.repos.filter((r) => !r.isPrivate),
          updates: shown(state.updates),
          closed: shown(state.closed),
        })
        this.meta = { at, error, v }
        await this.ctx.storage.put({ full: this.full, open: this.open, meta: this.meta })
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
    return { all: this.past.all?.v, open: this.past.open?.v }
  }

  async keepPast(who, v, text) {
    this.past[who] = { v, text }
    await this.ctx.storage.put(`past ${who}`, this.past[who])
  }

  readPast(all) {
    return (all ? this.past.all : this.past.open)?.text
  }

  watching() {
    return Date.now() - this.seen < WATCH_MS
  }

  read(all, known) {
    this.seen = Date.now()
    const v = `${this.meta.v}-${all ? "all" : "public"}`
    const head = JSON.stringify({ at: this.meta.at, error: this.meta.error, v, h: this.versions()[all ? "all" : "open"] })
    const state = all ? this.full : this.open
    return known === v || !state ? head : `${head.slice(0, -1)},"state":${state}}`
  }

  // A private repo and one that is not on the list get the same answer.
  async issue(all, repo, number, before, at) {
    const isPrivate = this.isPrivate.get(repo)
    if (isPrivate === undefined || (isPrivate && !all)) return { status: 404 }

    const now = Date.now()
    for (const [key, entry] of this.kept) if (entry.until < now) this.kept.delete(key)
    const key = [repo, number, before, at].join(" ")
    const kept = this.kept.get(key)
    if (kept) return kept.answer

    if (!all) {
      this.asked = this.asked.filter((t) => now - t < 60_000)
      if (this.asked.length >= PUBLIC_PER_MINUTE) return { status: 429 }
      this.asked.push(now)
    }
    const answer = this.ask({ repo, number, before })
    this.kept.set(key, { until: now + KEEP_MS, answer })
    const result = await answer
    if (result.status !== 200) this.kept.delete(key)
    return result
  }

  // The caller already checked who asks, and for what.
  async act(body) {
    const answer = await this.ask({ do: body })
    // The next look at a changed issue must not get the old one.
    for (const t of body.tasks ?? []) for (const key of this.kept.keys()) if (key.startsWith(t.number ? `${t.repo} ${t.number} ` : `${t.repo} `)) this.kept.delete(key)
    return answer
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
  const hasKey = () => same(/(?:^|;\s*)view=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1], env.VIEW_KEY)
  const visitor = async () => {
    const found = await visitorOf(req, env)
    if (found.away) throw new Away()
    return found
  }
  const isOwner = (user) => !!env.OWNER_ID && String(user?.id) === env.OWNER_ID
  const seesAll = async () => (await hasKey()) || isOwner((await visitor()).user)
  const isPc = async () => !!env.PUSH_KEY && same(req.headers.get("authorization") ?? "", `Bearer ${env.PUSH_KEY}`)

  if (url.pathname === "/api/state" && req.method === "GET") {
    return json(await board.read(await seesAll(), url.searchParams.get("v")))
  }
  if (url.pathname === "/api/issue" && req.method === "GET") {
    const [repo, number, before, at] = ["repo", "number", "before", "at"].map((k) => url.searchParams.get(k) ?? "")
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[1-9]\d{0,8}$/.test(number) || !/^[\w=+/:-]{0,200}$/.test(before) || !/^[\dTZ:.-]{0,30}$/.test(at)) {
      return json({ ok: false }, { status: 400 })
    }
    const answer = await board.issue(await seesAll(), repo, Number(number), before, at)
    return answer.status === 200 ? json(answer.body) : json({ ok: false }, { status: answer.status })
  }
  if (url.pathname === "/api/do" && req.method === "POST") {
    if (!isOurs || !(await seesAll())) return json({ ok: false }, { status: 403 })
    const { wanted, status: refused } = await readWanted(req)
    if (!wanted) return json({ ok: false }, { status: refused })
    const { status, body } = await board.act(wanted.job ?? wanted)
    return json(body ?? { ok: false }, { status })
  }

  if (url.pathname === "/api/rules" && (req.method === "GET" || req.method === "PUT")) {
    if (req.method === "PUT" && !isOurs) return json({ ok: false }, { status: 403 })
    const name = (url.searchParams.get("board") ?? "").toLowerCase()
    if (!isBoard(name)) return json({ ok: false }, { status: 400 })
    const hasOwn = !name && (await hasKey())
    const { user } = hasOwn ? {} : await visitor()
    if (!hasOwn && !user) return json({ ok: false }, { status: 401 })
    // The page still belongs to an earlier login of this browser.
    if (user && req.headers.get("x-login") !== user.tag) return json({ ok: false }, { status: 409 })
    const isOwn = hasOwn || (!name && isOwner(user))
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
  if (url.pathname === "/api/unlock" && req.method === "POST") {
    const { key } = await req.json().catch(() => ({}))
    if (!(await same(String(key ?? ""), env.VIEW_KEY))) return json({ ok: false }, { status: 403 })
    return json({ ok: true }, { headers: { "set-cookie": `view=${env.VIEW_KEY}; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict` } })
  }
  if (url.pathname === "/api/push" && req.method === "POST") {
    if (!(await isPc())) return json({ ok: false }, { status: 401 })
    return json(await board.push(await req.json()))
  }
  if (url.pathname === "/api/history" && req.method === "GET") {
    const text = await board.readPast(await seesAll())
    return text ? json(text) : json({ ok: false }, { status: 404 })
  }
  if (url.pathname === "/api/history" && req.method === "PUT") {
    if (!(await isPc())) return json({ ok: false }, { status: 401 })
    const [who, v] = [url.searchParams.get("for"), url.searchParams.get("v")]
    if (!["all", "open"].includes(who) || !/^[\da-f]{16}$/.test(v ?? "")) return json({ ok: false }, { status: 400 })
    // The PC already left private repos out of "open". Reading the text here would cost more time than a free Worker has.
    await board.keepPast(who, v, await req.text())
    return json({ ok: true })
  }
  if (url.pathname === "/api/live") {
    if (!(await isPc())) return json({ ok: false }, { status: 401 })
    if (req.headers.get("upgrade") !== "websocket") return json({ ok: false }, { status: 426 })
    return board.fetch(req)
  }
  if (url.pathname === "/manifest.webmanifest") {
    const manifest = await (await env.ASSETS.fetch(new Request(url))).json()
    // An app from Safari starts without the cookies of Safari, so it unlocks itself on its first start.
    const isSafari = /Safari/.test(req.headers.get("user-agent") ?? "") && !/Chrome|Chromium|Android/.test(req.headers.get("user-agent") ?? "")
    if (isSafari && (await hasKey())) manifest.start_url = `/#key=${env.VIEW_KEY}`
    return json(manifest, { headers: { "content-type": "application/manifest+json" } })
  }
  if (url.pathname.startsWith("/api/")) return json({ ok: false }, { status: 404 })
  return env.ASSETS.fetch(req)
}
