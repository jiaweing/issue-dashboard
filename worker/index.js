// Keeps the newest numbers that the PC sends, and serves them to the page.
// They are about public repos only, and nothing here changes anything on GitHub.
// One issue with its comments is asked from the PC over a socket that the PC keeps open.
// Somebody who logs in with GitHub reads and changes what their own account may, see login.js.
// Their rules are kept too, see rules.js. Who may call what is in routes.js.
import { DurableObject } from "cloudflare:workers"
import { check } from "../actions.mjs"
import { QUERIES } from "../queries.mjs"
import { canLogin, finishLogin, keepCookie, Login, logout, mayRead, passOn, same, startLogin, visitorOf } from "./login.js"
import { ROUTES, routeOf } from "./routes.js"
import { isBoard, moveOldRules, readRules, Rules, rulesOf } from "./rules.js"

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

const refuse = (status) => json({ ok: false }, { status })

// What each address of routes.js does. `user` and `session` are there where a login is needed. Nothing (null) is a 404.
const DOES = {
  "GET /api/state": async ({ url, board }) => json(await board.read(url.searchParams.get("v"))),

  async "GET /api/issue"({ url, board }) {
    const [repo, number, before, at] = ["repo", "number", "before", "at"].map((k) => url.searchParams.get(k) ?? "")
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[1-9]\d{0,8}$/.test(number) || !/^[\w=+/:-]{0,200}$/.test(before) || !/^[\dTZ:.-]{0,30}$/.test(at)) return refuse(400)
    const answer = await board.issue(repo, Number(number), before, at)
    return answer.status === 200 ? json(answer.body) : refuse(answer.status)
  },

  async "GET /api/history"({ board }) {
    const text = await board.readPast()
    return text ? json(text) : null
  },

  "GET /api/login": ({ req, env }) => (canLogin(env) ? startLogin(req, env) : null),
  "GET /api/login/done": ({ req, env }) => (canLogin(env) ? finishLogin(req, env) : null),
  async "GET /api/me"({ req, env, visitor }) {
    if (!canLogin(env)) return null
    const { user } = await visitor()
    const me = user && { tag: user.tag, login: user.login, picture: user.picture, accounts: user.accounts }
    const manage = env.GITHUB_APP ? `https://github.com/apps/${env.GITHUB_APP}/installations/new` : ""
    return json({ can: true, me: me ?? null, manage }, me && { headers: { "set-cookie": keepCookie(req) } })
  },
  "POST /api/logout": async ({ req, env }) => json({ ok: true }, { headers: { "set-cookie": await logout(req, env) } }),

  async "GET /api/rules"({ url, env, user }) {
    const name = boardIn(url)
    if (!isBoard(name)) return refuse(400)
    await moveOldRules(env, user, name)
    return json({ of: String(user.id), ok: true, ...(await rulesOf(env, user).read(name, user.tag)) })
  },
  async "PUT /api/rules"({ url, req, env, user }) {
    const name = boardIn(url)
    if (!isBoard(name)) return refuse(400)
    const { sent, status } = await readRules(req)
    if (!sent) return refuse(status)
    const kept = await rulesOf(env, user).write(name, user.tag, sent)
    return kept ? json({ of: String(user.id), ...kept }, { status: kept.ok ? 200 : 412 }) : refuse(507)
  },

  async "POST /api/my/do"({ req, session }) {
    const { wanted, status: refused } = await readWanted(req)
    if (!wanted) return refuse(refused)
    const { status, body } = await session.act(wanted)
    return json(body ?? { ok: false }, { status })
  },
  async "GET /api/github/*"({ url, req, visitor }) {
    const path = url.pathname.slice("/api/github".length)
    return mayRead(path) ? passOn(path + url.search, visitor, { accept: req.headers.get("accept") }) : refuse(403)
  },
  async "POST /api/github/graphql"({ req, visitor }) {
    const { query, variables } = (await req.json().catch(() => null)) ?? {}
    // Only the questions of the page. None of them changes anything.
    return QUERIES.includes(query) ? passOn("/graphql", visitor, { accept: req.headers.get("accept"), body: JSON.stringify({ query, variables }) }) : refuse(403)
  },

  "POST /api/push": async ({ req, board }) => json(await board.push(await req.json())),
  async "PUT /api/history"({ url, req, board }) {
    const v = url.searchParams.get("v")
    if (url.searchParams.get("for") !== "open" || !/^[\da-f]{16}$/.test(v ?? "")) return refuse(400)
    // Reading the text here would cost more time than a free Worker has. The PC knows public repos only.
    await board.keepPast(v, await req.text())
    return json({ ok: true })
  },
  "GET /api/live": ({ req, board }) => (req.headers.get("upgrade") === "websocket" ? board.fetch(req) : refuse(426)),
}
const boardIn = (url) => (url.searchParams.get("board") ?? "").toLowerCase()

// An address that is not in the table, or has no known caller there, must not go live.
for (const name of new Set([...Object.keys(ROUTES), ...Object.keys(DOES)]))
  if (!Object.hasOwn(DOES, name) || !["all", "login", "pc"].includes(ROUTES[name])) throw new Error(`${name} is missing in routes.js or in index.js`)

export default {
  fetch: (req, env) =>
    answer(req, env).catch((e) => {
      if (e instanceof Away) return refuse(503)
      throw e
    }),
}

async function answer(req, env) {
  const url = new URL(req.url)
  const route = routeOf(req.method, url.pathname)
  if (!route) return url.pathname.startsWith("/api/") ? refuse(404) : env.ASSETS.fetch(req)
  const who = ROUTES[route]

  if (who === "pc") {
    if (!env.PUSH_KEY || !(await same(req.headers.get("authorization") ?? "", `Bearer ${env.PUSH_KEY}`))) return refuse(401)
  } else if (req.method !== "GET" && req.headers.get("origin") !== url.origin) return refuse(403)

  const visitor = async () => {
    const found = await visitorOf(req, env)
    if (found.away) throw new Away()
    return found
  }
  const { user, session } = who === "login" ? await visitor() : {}
  if (who === "login" && !user) return refuse(401)
  // The page still belongs to an earlier login of this browser.
  if (who === "login" && req.headers.get("x-login") !== user.tag) return refuse(409)

  const board = env.BOARD.get(env.BOARD.idFromName("main"))
  return (await DOES[route]({ req, env, url, board, user, session, visitor })) ?? refuse(404)
}
