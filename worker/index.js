// Keeps the newest numbers that the PC sends, and serves them to the page.
// Visitors see public repos. A device that opened the private link once sees all of them.
import { DurableObject } from "cloudflare:workers"

const WATCH_MS = 45_000
const PAGES = ["/updates", "/closed"]

export class Board extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.seen = 0
    ctx.blockConcurrencyWhile(async () => {
      this.meta = (await ctx.storage.get("meta")) ?? { at: null, error: null, v: "" }
      this.full = (await ctx.storage.get("full")) ?? null
      this.open = (await ctx.storage.get("open")) ?? null
    })
  }

  async push({ idle, at, error, v, state }) {
    if (!idle) {
      if (state) {
        const hidden = new Set(state.repos.filter((r) => r.isPrivate).map((r) => r.name))
        const shown = (list) => list.filter((i) => !hidden.has(i.repo))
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
        if (v !== this.meta.v) return { watching: this.watching(), need: true }
        this.meta = { at, error, v }
        await this.ctx.storage.put("meta", this.meta)
      }
    }
    return { watching: this.watching(), need: false }
  }

  watching() {
    return Date.now() - this.seen < WATCH_MS
  }

  read(all, known) {
    this.seen = Date.now()
    const v = `${this.meta.v}-${all ? "all" : "public"}`
    const head = JSON.stringify({ at: this.meta.at, error: this.meta.error, v })
    const state = all ? this.full : this.open
    return known === v || !state ? head : `${head.slice(0, -1)},"state":${state}}`
  }
}

async function same(a, b) {
  if (!a || !b) return false
  const hash = (s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
  const [x, y] = await Promise.all([hash(a), hash(b)])
  return crypto.subtle.timingSafeEqual(x, y)
}

const json = (body, init = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    ...init,
    headers: { "content-type": "application/json", "cache-control": "private, no-store", "x-robots-tag": "noindex", ...init.headers },
  })

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const board = env.BOARD.get(env.BOARD.idFromName("main"))

    if (url.pathname === "/api/state" && req.method === "GET") {
      const cookie = /(?:^|;\s*)view=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1]
      return json(await board.read(await same(cookie, env.VIEW_KEY), url.searchParams.get("v")))
    }
    if (url.pathname === "/api/unlock" && req.method === "POST") {
      const { key } = await req.json().catch(() => ({}))
      if (!(await same(String(key ?? ""), env.VIEW_KEY))) return json({ ok: false }, { status: 403 })
      return json({ ok: true }, { headers: { "set-cookie": `view=${env.VIEW_KEY}; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict` } })
    }
    if (url.pathname === "/api/push" && req.method === "POST") {
      if (!env.PUSH_KEY || !(await same(req.headers.get("authorization") ?? "", `Bearer ${env.PUSH_KEY}`))) return json({ ok: false }, { status: 401 })
      return json(await board.push(await req.json()))
    }
    if (PAGES.includes(url.pathname)) return env.ASSETS.fetch(new Request(new URL("/", url), req))
    return env.ASSETS.fetch(req)
  },
}