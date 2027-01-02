// Log in with GitHub, through a GitHub App that may only do what the board does.
// The browser gets one cookie that scripts cannot read, with the sealed name of its session. GitHub's tokens stay here:
// each session is an object of its own, which keeps them sealed, renews them and makes the changes of its visitor.
import { DurableObject } from "cloudflare:workers"
import { gitHub, work } from "../actions.mjs"
import { rulesOf } from "./rules.js"

const API = "https://api.github.com"
const OAUTH = "https://github.com/login/oauth"
const SESSION = "__Host-session"
const COMING = "__Host-login"
const COMING_S = 600
const SESSION_S = 180 * 86_400
// A token is renewed this long before it ends.
const SPARE_MS = 5 * 60_000
// How long GitHub's word on who somebody is counts.
const CHECK_MS = 10 * 60_000
const MINE_MS = 5 * 60_000
const ANSWER_MS = 8_000
const JOB_MS = 2 * 86_400_000
// A free Worker may ask 50 things at once. A long job goes on in the next turn.
const ASKS_PER_TURN = 25
const MAX_ACCOUNTS = 10

export const canLogin = (env) => !!(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.SESSION_KEY)

const bytes = new TextEncoder()
const toText = (data) => btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")
const toBytes = (text) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))
const random = () => toText(crypto.getRandomValues(new Uint8Array(32)))
const digest = (text) => crypto.subtle.digest("SHA-256", bytes.encode(text))
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// What is sealed for one use opens for no other.
const keyOf = async (env) => crypto.subtle.importKey("raw", await digest(env.SESSION_KEY), "AES-GCM", false, ["encrypt", "decrypt"])
async function seal(env, use, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bytes.encode(use) }, await keyOf(env), bytes.encode(JSON.stringify(value)))
  return `${toText(iv)}.${toText(data)}`
}
async function unseal(env, use, text) {
  try {
    const [iv, data] = text.split(".").map(toBytes)
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: bytes.encode(use) }, await keyOf(env), data)))
  } catch {
    return null
  }
}

const cookieOf = (req, name) => (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1)
const cookie = (name, value, seconds, site) => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=${site}`

const askGitHub = (path, token, init = {}) =>
  fetch(API + path, {
    ...init,
    headers: { accept: "application/vnd.github+json", ...init.headers, authorization: `Bearer ${token}`, "user-agent": "issue-dashboard" },
    signal: AbortSignal.timeout(20_000),
  })

// GitHub answers a refused code or token with 200 and an error in the text.
async function askTokens(env, body) {
  const res = await fetch(`${OAUTH}/access_token`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "user-agent": "issue-dashboard" },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, ...body }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  const found = await res.json()
  if (!found.access_token) return null
  const ends = (seconds) => Date.now() + (seconds ?? SESSION_S) * 1000
  return { token: found.access_token, until: ends(found.expires_in), renew: found.refresh_token, renewUntil: ends(found.refresh_token_expires_in) }
}

// Ends a token at GitHub.
async function endToken(env, token) {
  const res = await fetch(`${API}/applications/${env.GITHUB_CLIENT_ID}/token`, {
    method: "DELETE",
    headers: {
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      authorization: `Basic ${btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`)}`,
      "user-agent": "issue-dashboard",
    },
    body: JSON.stringify({ access_token: token }),
    signal: AbortSignal.timeout(10_000),
  })
  // 404 and 422: GitHub does not know this token any more.
  if (![204, 404, 422].includes(res.status)) throw new Error(`GitHub answered ${res.status}`)
}

export class Login extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    // A page sends this along with its changes, so that they never run with a later login of the same browser.
    this.tag = ctx.id.toString().slice(0, 16)
    this.mine = { at: 0, list: [] } // repos that this account may write to
    this.checked = 0
    this.asked = 0
    this.enders = new Map() // job id -> { promise, resolve }
    this.go = gitHub((path, init) => this.send(path, init), { isApp: true })
    ctx.blockConcurrencyWhile(async () => {
      this.kept = (await ctx.storage.get("login")) ?? null // { user, accounts, tokens (sealed), over }
      this.tokens = this.kept && (await unseal(env, "tokens", this.kept.tokens))
      this.jobs = new Map([...(await ctx.storage.list({ prefix: "job:" })).values()].map((j) => [j.id, j]))
      for (const j of this.jobs.values()) if (!j.done) this.enders.set(j.id, Promise.withResolvers())
    })
  }

  // The change counts at once. Sealing takes a moment, and what was forgotten or replaced meanwhile is not written.
  async keep({ tokens = this.tokens, ...rest }) {
    this.tokens = tokens
    this.kept = { ...this.kept, ...rest }
    const sealed = await seal(this.env, "tokens", tokens)
    if (!this.kept || this.tokens !== tokens) return
    this.kept = { ...this.kept, tokens: sealed }
    await this.ctx.storage.put("login", this.kept)
  }
  // Until a renewal is over, nobody knows which token is the last one.
  async renewed() {
    while (this.renewing) await this.renewing.catch(() => {})
  }

  // The caller already asked GitHub who it is. A login of the same account goes on here, together with its jobs.
  async begin(user, accounts, tokens) {
    await this.renewed()
    const old = this.tokens
    await this.keep({ user, accounts, tokens, over: false })
    this.checked = Date.now()
    this.mine.at = 0
    await this.plan()
    if (old) await endToken(this.env, old.token).catch(() => {})
  }

  isOf(id) {
    return !!this.kept && !this.kept.over && this.kept.user.id === id
  }

  // Who is logged in here, with a token that works. Null when nobody is. Throws when GitHub does not say.
  async who() {
    if (!this.kept || this.kept.over || !this.tokens) return null
    if (this.tokens.until - Date.now() < SPARE_MS) {
      this.renewing ??= this.renew().finally(() => (this.renewing = null))
      await this.renewing
    } else if (Date.now() - this.checked > CHECK_MS) {
      this.checking ??= this.check().finally(() => (this.checking = null))
      await this.checking
    }
    return this.kept && !this.kept.over ? { ...this.kept.user, accounts: this.kept.accounts, token: this.tokens.token, tag: this.tag } : null
  }

  // A renewal works once, so there is only one at a time and its result is kept at once.
  async renew() {
    try {
      const tokens = this.tokens.renew && (await askTokens(this.env, { grant_type: "refresh_token", refresh_token: this.tokens.renew }))
      if (!tokens) return await this.forget()
      await this.keep({ tokens })
      this.checked = Date.now()
      await this.plan()
    } catch (e) {
      if (this.tokens && this.tokens.until < Date.now()) throw e
    }
  }

  async check() {
    const { tokens } = this
    const res = await askGitHub("/user", tokens.token).catch(() => null)
    const user = res?.ok && userOf(await res.json())
    // The answer is about a token that was replaced meanwhile.
    if (!this.kept || this.tokens !== tokens) return
    if (res?.status === 401) return this.forget()
    if (!user) return
    this.checked = Date.now()
    if (user.id !== this.kept.user.id) return this.forget()
    if (user.login !== this.kept.user.login || user.picture !== this.kept.user.picture) await this.keep({ user })
  }

  // From here on the session counts for nothing. When GitHub does not answer, the alarm ends the token later.
  async end() {
    if (!this.kept) return
    if (!this.tokens) return this.forget()
    await this.keep({ over: true })
    await this.renewed()
    if (!this.kept) return
    const { tokens } = this
    try {
      await endToken(this.env, tokens.token)
    } catch {
      // A token that has run out needs no end any more.
      if (tokens.until > Date.now()) return this.ctx.storage.setAlarm(Date.now() + 60_000)
    }
    if (this.tokens === tokens) await this.forget()
  }

  async forget() {
    const user = this.kept?.user
    this.kept = null
    this.tokens = null
    this.jobs.clear()
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
    // Without an answer the rules go with the last day of this login.
    if (user) await rulesOf(this.env, user).leave(this.tag).catch(() => {})
  }

  async send(path, init) {
    for (let again = false; ; again = true) {
      const me = await this.who()
      if (!me) throw new Error("You were logged out.")
      this.asked++
      const res = await askGitHub(path, me.token, init)
      if (res.status !== 401 || again) return res
      this.doubt()
    }
  }
  // GitHub refused the token, so the next question first asks whether it still counts.
  doubt() {
    this.checked = 0
  }

  async writable() {
    if (Date.now() - this.mine.at > MINE_MS) this.mine = { at: Date.now(), list: await this.go.ask({ what: "repos" }) }
    return this.mine.list
  }
  async find(name) {
    if (!(await this.writable()).some((r) => r.name === name)) throw new Error("This account may not write to this repo, or the app was not given it.")
  }
  async change(task) {
    await this.find(task.repo)
    return this.go.write(task)
  }

  // Answers a question, or starts a job. A long job answers with what is done so far, and the page asks again.
  async act({ ask, job: wanted }) {
    try {
      if (!(await this.who())) return { status: 401 }
      if (wanted) {
        const job = this.jobs.get(wanted.id) ?? (await this.start(wanted))
        await Promise.race([this.enders.get(job.id)?.promise, sleep(ANSWER_MS)])
        return { status: 200, body: { results: job.results } }
      }
      if (ask.repo) await this.find(ask.repo)
      return { status: 200, body: ask.what === "repos" ? await this.writable() : await this.go.ask(ask) }
    } catch (e) {
      return { status: 422, body: { error: e.message } }
    }
  }

  // Kept before it starts, and done by the alarm, so it goes on without the page and the same job never runs twice.
  async start({ id, tasks }) {
    const job = { id, at: Date.now(), tasks, results: [] }
    this.jobs.set(id, job)
    this.enders.set(id, Promise.withResolvers())
    // Written together, so that no job waits for an alarm that was never set.
    await Promise.all([this.save(job), this.ctx.storage.setAlarm(Date.now())])
    return job
  }
  save(job) {
    return this.kept && this.ctx.storage.put(`job:${job.id}`, job)
  }

  async alarm() {
    if (this.kept?.over) return this.end()
    this.asked = 0
    for (const job of this.jobs.values()) {
      if (job.done) continue
      await work(job, (task) => this.change(task), () => this.save(job), () => !!this.kept && !this.kept.over && this.asked < ASKS_PER_TURN)
      if (!this.kept) return
      if (this.kept.over) return this.end()
      if (job.results.length < job.tasks.length) return this.ctx.storage.setAlarm(Date.now())
      Object.assign(job, { done: true, tasks: [] })
      await this.save(job)
      this.enders.get(job.id)?.resolve()
      this.enders.delete(job.id)
    }
    for (const job of this.jobs.values()) {
      if (Date.now() - job.at < JOB_MS) continue
      this.jobs.delete(job.id)
      await this.ctx.storage.delete(`job:${job.id}`)
    }
    if (!this.tokens || this.tokens.renewUntil < Date.now()) return this.forget()
    await this.plan()
  }

  // Nothing stays here after the last day on which the login could be renewed.
  async plan() {
    // Somebody who logged out waits for an earlier alarm.
    if (this.tokens && !this.kept?.over && ![...this.jobs.values()].some((j) => !j.done)) await this.ctx.storage.setAlarm(this.tokens.renewUntil + 60_000)
  }
}

const userOf = ({ id, login, avatar_url }) => ({ id, login, picture: /^https:\/\/avatars\.githubusercontent\.com\/([\w/]+)/.exec(avatar_url)?.[1] ?? "" })

const sessionAt = (env, id) => env.LOGIN.get(env.LOGIN.idFromName(id))

// The id of the session of a request, or null.
async function idOf(req, env) {
  const text = canLogin(env) && cookieOf(req, SESSION)
  const id = text && (await unseal(env, "session", text))
  return typeof id === "string" ? id : null
}
// Lax: GitHub leads back here from its own site, and a stricter cookie would not come along, so the old session could not
// end. What changes something is a POST, which brings no Lax cookie from another site, and the Worker checks the origin too.
const sessionCookie = (sealed) => cookie(SESSION, sealed, SESSION_S, "Lax")
// The same cookie with a new end, so that somebody who comes back stays logged in.
export const keepCookie = (req) => sessionCookie(cookieOf(req, SESSION))

// Answers { user } for somebody who is logged in, {} for everybody else, and { away } when GitHub does not say.
export async function visitorOf(req, env) {
  const id = await idOf(req, env)
  if (!id) return {}
  const session = sessionAt(env, id)
  try {
    const user = await session.who()
    return user ? { user, session } : {}
  } catch {
    return { away: true }
  }
}

const leave = (to, cookies = []) => {
  const headers = new Headers({ location: to, "cache-control": "no-store", "referrer-policy": "no-referrer" })
  for (const c of cookies) headers.append("set-cookie", c)
  return new Response(null, { status: 302, headers })
}

// The first step: GitHub asks the visitor. It is also where GitHub leads to after somebody chose repos for the app.
export async function startLogin(req, env) {
  const { origin } = new URL(req.url)
  const coming = { state: random(), verifier: random(), until: Date.now() + COMING_S * 1000 }
  const query = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: `${origin}/api/login/done`,
    scope: "offline_access",
    state: coming.state,
    code_challenge: toText(await digest(coming.verifier)),
    code_challenge_method: "S256",
  })
  // GitHub sends the visitor back from another site, which a stricter cookie would not survive.
  return leave(`${OAUTH}/authorize?${query}`, [cookie(COMING, await seal(env, "login", coming), COMING_S, "Lax")])
}

// The accounts that a board of this login shows: its own, those that gave the app repos, and its organizations.
async function accountsOf(login, token) {
  const read = (path) => askGitHub(path, token).then((r) => (r.ok ? r.json() : null), () => null)
  const [given, orgs, open] = await Promise.all([read("/user/installations?per_page=100"), read("/user/orgs?per_page=100"), read(`/users/${login}/orgs?per_page=100`)])
  const names = [login, ...(given?.installations ?? []).map((i) => i.account?.login), ...(orgs ?? []).map((o) => o.login), ...(open ?? []).map((o) => o.login)]
  return [...new Set(names.filter((n) => /^[\w-]+$/.test(n ?? "")))].slice(0, MAX_ACCOUNTS)
}

// The second step: the visitor comes back with a code, which counts only together with the cookie of the first step.
export async function finishLogin(req, env) {
  const url = new URL(req.url)
  const clear = cookie(COMING, "", 0, "Lax")
  let tokens
  const failed = async (why) => {
    // A login that came to nothing leaves no token behind.
    if (tokens) await endToken(env, tokens.token).catch(() => {})
    return leave(`/#login=${why}`, [clear])
  }
  const text = cookieOf(req, COMING)
  const coming = text && (await unseal(env, "login", text))
  const [state, code] = ["state", "code"].map((k) => url.searchParams.get(k) ?? "")
  if (!coming || coming.until < Date.now() || !(await same(state, coming.state))) return failed("late")
  if (!code) return failed("stopped")
  try {
    tokens = await askTokens(env, { code, redirect_uri: `${url.origin}/api/login/done`, code_verifier: coming.verifier })
    if (!tokens) return await failed("refused")
    const res = await askGitHub("/user", tokens.token)
    if (!res.ok) return await failed("refused")
    const user = userOf(await res.json())
    const accounts = await accountsOf(user.login, tokens.token)

    // Somebody else who was logged in here is logged out.
    const old = await idOf(req, env)
    const stays = !!old && (await sessionAt(env, old).isOf(user.id))
    if (old && !stays) await sessionAt(env, old).end()
    const id = stays ? old : random()
    await sessionAt(env, id).begin(user, accounts, tokens)
    return leave("/#in", [clear, sessionCookie(await seal(env, "session", id))])
  } catch {
    return failed("away")
  }
}

export async function logout(req, env) {
  const id = await idOf(req, env)
  if (id) await sessionAt(env, id).end()
  return cookie(SESSION, "", 0, "Lax")
}

export async function same(a, b) {
  if (!a || !b) return false
  const [x, y] = await Promise.all([digest(a), digest(b)])
  return crypto.subtle.timingSafeEqual(x, y)
}

// What the page reads with the login of its visitor. Everything else is turned down, changes too: they go through /api/my.
const REPO = "/repos/[\\w.-]+/[\\w.-]+"
const READS = new RegExp(`^(/users/[\\w-]+(/repos)?|/search/issues|${REPO}/issues/comments|${REPO}/issues/\\d+(/comments)?)$`)
const SHOWN = ["content-type", "x-ratelimit-remaining", "x-ratelimit-resource", "x-ratelimit-reset", "retry-after"]
export const mayRead = (path) => READS.test(path)

// `visitor()` says who asks. A token can be renewed while a question is on its way, so a refused one is asked once more.
// Only a login that is over answers 401, because the page forgets its visitor then.
export async function passOn(path, visitor, { accept, body }) {
  const nobody = () => new Response(null, { status: 401, headers: { "cache-control": "no-store" } })
  const ask = ({ user }) => askGitHub(path, user.token, { method: body ? "POST" : "GET", body, headers: { ...(/^application\/vnd\.github[\w.+-]*$/.test(accept ?? "") && { accept }), ...(body && { "content-type": "application/json" }) } })
  let who = await visitor()
  if (!who.user) return nobody()
  let res = await ask(who)
  if (res.status === 401) {
    await who.session.doubt()
    who = await visitor()
    if (!who.user) return nobody()
    res = await ask(who)
  }
  const headers = new Headers({ "cache-control": "private, no-store" })
  for (const name of SHOWN) if (res.headers.has(name)) headers.set(name, res.headers.get(name))
  return new Response(res.body, { status: res.status === 401 ? 502 : res.status, headers })
}
