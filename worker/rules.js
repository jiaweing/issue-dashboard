// Keeps the rules of somebody, so that all of their devices show the same cards: one object for each account that is
// logged in. The names in them may be private, so they go only to who they belong to.
import { DurableObject } from "cloudflare:workers"

const MAX_BODY = 300_000
const MAX_BOARDS = 30
const DAY_MS = 86_400_000
// As long as a login can last without a visit.
const LOGIN_MS = 185 * DAY_MS

export class Rules extends DurableObject {
  // `login` is the login that asks. The rules stay for as long as one of them is left.
  async read(board, login) {
    if (login) await this.stay(login)
    return (await this.ctx.storage.get(`board:${board}`)) ?? { v: "", rules: [] }
  }

  // `v` is what the device saw last. When another device was faster, this one gets its rules and merges them first.
  async write(board, login, { v, rules }) {
    const key = `board:${board}`
    const now = await this.read(board, login)
    if (now.v !== v) return { ok: false, ...now }
    if (!now.v && (await this.ctx.storage.list({ prefix: "board:" })).size >= MAX_BOARDS) return null
    const next = { v: crypto.randomUUID(), rules }
    await this.ctx.storage.put(key, next)
    return { ok: true, ...next }
  }

  async stay(login) {
    const until = Date.now() + LOGIN_MS
    if (((await this.ctx.storage.get(`login:${login}`)) ?? 0) > until - DAY_MS) return
    await this.ctx.storage.put(`login:${login}`, until)
    await this.ctx.storage.setAlarm(until)
  }
  // Somebody logged out. With their last login the rules go too.
  async leave(login) {
    await this.ctx.storage.delete(`login:${login}`)
    await this.tidy()
  }
  async tidy() {
    const logins = await this.ctx.storage.list({ prefix: "login:" })
    const ends = [...logins.values()].filter((until) => until > Date.now())
    if (ends.length) return this.ctx.storage.setAlarm(Math.max(...ends))
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }
  alarm() {
    return this.tidy()
  }
}

export const rulesOf = (env, user) => env.RULES.get(env.RULES.idFromName(`user:${user.id}`))

// The rules of OWNER_ID were kept apart once. They go to the login of that account, and to nobody else.
export async function moveOldRules(env, user, board) {
  if (!env.OWNER_ID || String(user.id) !== env.OWNER_ID || ![user.accounts.join("+").toLowerCase(), ""].includes(board)) return
  const mine = rulesOf(env, user)
  if ((await mine.read(board, user.tag)).v) return
  const { rules } = await env.RULES.get(env.RULES.idFromName("own")).read("", "")
  if (rules.length) await mine.write(board, user.tag, { v: "", rules })
}

// The names of a board as they are in its address. The site's own board has none.
export const isBoard = (name) => /^[\w+-]{0,400}$/.test(name)

const isText = (value, max) => typeof value === "string" && value.length > 0 && value.length <= max
const isRule = (r) =>
  !!r && typeof r === "object" && isText(r.id, 40) && isText(r.text, 2000) && (r.name === undefined || isText(r.name, 60)) && (r.off === undefined || r.off === true) && Array.isArray(r.in) && r.in.length <= 30 && r.in.every((p) => isText(p, 210))

// What a page sent: { sent }, or the status that turns it down.
export async function readRules(req) {
  if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return { status: 415 }
  const text = await req.text()
  if (text.length > MAX_BODY) return { status: 413 }
  try {
    const { v, rules } = JSON.parse(text)
    if (typeof v !== "string" || v.length > 40 || !Array.isArray(rules) || rules.length > 100 || !rules.every(isRule)) return { status: 400 }
    // Nothing else that was in there is kept.
    return { sent: { v, rules: rules.map(({ id, name, text, in: places, off }) => ({ id, ...(name && { name }), text, in: places, ...(off && { off }) })) } }
  } catch {
    return { status: 400 }
  }
}
