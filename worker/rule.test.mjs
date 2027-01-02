// The rule of this site, see AGENTS.md: nobody acts through somebody else's GitHub account or sees what is private there.
// Every address and every kind of change is called here by somebody without a login, by a friend who has no rights and by
// the owner of the repos. GitHub is made up, and it writes down who asked for what. Run with: bun run test:rule
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { after, before, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare"
import { markOf, QUESTIONS, TASKS } from "../actions.mjs"
import { COMMENTS, REPOS } from "../queries.mjs"
import { ROUTES } from "./routes.js"

const root = fileURLToPath(new URL("..", import.meta.url))
const SITE = "https://issues.test"
const PUSH_KEY = "the key of the pc"
const SECRET = "owner/secret"
const OPEN = "owner/open"
const FRIENDS = "friend/diary"
// Everything private starts with one of these words, so that one look finds it in an answer.
const PRIVATE = { owner: /secret/i, friend: /diary/i }
const PEOPLE = { owner: 1, friend: 2 }
const REPO = { [SECRET]: { isPrivate: true, writers: ["owner"] }, [OPEN]: { isPrivate: false, writers: ["owner"] }, [FRIENDS]: { isPrivate: true, writers: ["friend"] } }
const sees = (name, repo) => !!REPO[repo] && (!REPO[repo].isPrivate || REPO[repo].writers.includes(name))

// The made-up GitHub. Like the real one it decides by the token, and `asked` has everything that reached it.
const tokens = new Map() // token -> name
let asked = []
const answer = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const issueOf = (repo, number) => ({ number, node_id: `I ${repo}`, title: `About ${repo}`, body: "The text", state: "open", html_url: `https://github.com/${repo}/issues/${number}` })
const repoOf = (name, repo) => ({ node_id: `R ${repo}`, full_name: repo, private: REPO[repo].isPrivate, archived: false, has_issues: true, permissions: { push: REPO[repo].writers.includes(name) } })

async function gitHub(req) {
  const url = new URL(req.url)
  const text = await req.text()
  const body = text ? JSON.parse(text) : undefined
  if (url.href === "https://github.com/login/oauth/access_token") {
    const token = `token ${tokens.size} of ${body.code}`
    tokens.set(token, body.code)
    return answer({ access_token: token, expires_in: 28_800, refresh_token: `r ${token}`, refresh_token_expires_in: 15_000_000 })
  }
  assert.equal(url.origin, "https://api.github.com")
  const path = url.pathname
  if (path.startsWith("/applications/")) {
    tokens.delete(body.access_token)
    return answer(null, 204)
  }
  const name = tokens.get((req.headers.get("authorization") ?? "").replace("Bearer ", ""))
  const isWrite = path === "/graphql" ? body.query.startsWith("mutation") : req.method !== "GET" && path !== "/markdown"
  asked.push({ name, path, method: req.method, isWrite })
  if (!name) return answer({ message: "Bad credentials" }, 401)

  if (path === "/user") return answer({ id: PEOPLE[name], login: name, avatar_url: `https://avatars.githubusercontent.com/u/${PEOPLE[name]}` })
  if (path === "/user/installations") return answer({ installations: [{ id: PEOPLE[name], account: { login: name } }] })
  if (/^\/user\/installations\/\d+\/repositories$/.test(path)) return answer({ repositories: Object.keys(REPO).filter((r) => sees(name, r)).map((r) => repoOf(name, r)) })
  if (/^\/(user|users\/\w+)\/orgs$/.test(path)) return answer([])
  if (path === "/markdown") return new Response(`<p>${body.text}</p>`)
  if (path === "/search/issues") return answer({ items: Object.keys(REPO).filter((r) => sees(name, r)).map((r) => issueOf(r, 1)) })
  if (path === "/graphql") return answer(graph(name, body))

  const [, repo, rest] = /^\/repos\/([^/]+\/[^/]+)\/(.+)$/.exec(path) ?? assert.fail(`Nobody made up ${path}`)
  if (!sees(name, repo)) return answer({ message: "Not Found" }, 404)
  if (isWrite && !REPO[repo].writers.includes(name)) return answer({ message: "Must have admin rights" }, 403)
  if (req.method === "DELETE") return answer(null, 204)
  if (isWrite) return answer({ number: 9 }, 201)
  if (/^issues\/comments\/\d+$/.test(rest)) return answer({ user: { login: REPO[repo].writers[0] }, issue_url: `https://api.github.com/repos/${repo}/issues/1`, body: `A comment in ${repo}` })
  if (/^issues\/\d+$/.test(rest)) return answer(issueOf(repo, Number(rest.split("/")[1])))
  if (rest === "issues") return answer([issueOf(repo, 1)])
  if (rest === "issues/comments" || rest === "issues/1/comments") return answer([{ id: 55, body: `A comment in ${repo}` }])
  if (rest === "labels") return answer([{ name: "bug", color: "ff0000" }])
  if (rest === "assignees") return answer([{ login: name }])
  if (rest === "actions/runs") return answer({ workflow_runs: [] })
  return assert.fail(`Nobody made up ${path}`)
}
function graph(name, { query, variables }) {
  const list = Object.keys(REPO).filter((r) => sees(name, r))
  if (query.startsWith("mutation")) return REPO[variables.id.slice(2)]?.writers.includes(name) ? { data: {} } : { errors: [{ type: "FORBIDDEN", message: "No" }] }
  if (query === REPOS) return { data: { repositoryOwner: { repositories: { nodes: list.filter((r) => r.startsWith(variables.login)).map((r) => ({ nameWithOwner: r })) } } } }
  if (query === COMMENTS) return { data: { nodes: variables.ids.map((id) => id.slice(2)).filter((r) => list.includes(r)).map((r) => ({ url: issueOf(r, 1).html_url })) } }
  if (query.includes("HEAD:")) {
    const repo = `${variables.owner}/${variables.name}`
    return { data: { repository: list.includes(repo) ? { isPrivate: REPO[repo].isPrivate, d0: { entries: [{ name: "bug.md", object: { text: `For ${repo}` } }] } } : null } }
  }
  return assert.fail(`Nobody made up ${query}`)
}

const files = [...readdirSync(`${root}/worker`).filter((f) => f.endsWith(".js") && !f.startsWith("deploy-")).map((f) => `worker/${f}`), "actions.mjs", "queries.mjs"]
files.sort((a, b) => (b === "worker/index.js") - (a === "worker/index.js"))
const source = Object.fromEntries(files.map((path) => [path, readFileSync(`${root}/${path}`, "utf8")]))
let site
const who = {}

// Calls the site as somebody. Whatever GitHub is asked for that must carry the login of this person and of nobody else.
async function call(as, method, path, { body, headers = {}, tag = who[as]?.tag } = {}) {
  asked = []
  const isJson = body !== undefined && typeof body !== "string"
  const res = await site.dispatchFetch(SITE + path, {
    method,
    redirect: "manual",
    headers: { ...(who[as] && { cookie: who[as].cookie }), ...(tag && { "x-login": tag }), ...(method !== "GET" && { origin: SITE }), ...(isJson && { "content-type": "application/json" }), ...headers },
    body: isJson ? JSON.stringify(body) : body,
  })
  const text = await res.text()
  for (const a of asked) assert.equal(a.name, as, `${as} made ${a.name} ask for ${a.method} ${a.path}`)
  for (const [name, words] of Object.entries(PRIVATE)) if (name !== as) assert.doesNotMatch(text, words, `${as} got something private of ${name} from ${method} ${path}`)
  if (path.startsWith("/api/")) assert.match(res.headers.get("cache-control") ?? "", /no-store/, `${path} may be kept by somebody in between`)
  return { status: res.status, text, headers: res.headers, json: () => JSON.parse(text) }
}
const cookieIn = (res, name) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`) && !c.startsWith(`${name}=;`))?.split(";")[0]
async function login(name) {
  delete who[name]
  const first = await call(name, "GET", "/api/login")
  const state = new URL(first.headers.get("location")).searchParams.get("state")
  const done = await call(name, "GET", `/api/login/done?code=${name}&state=${state}`, { headers: { cookie: cookieIn(first, "__Host-login") } })
  assert.equal(done.headers.get("location"), "/#in")
  who[name] = { cookie: cookieIn(done, "__Host-session") }
  const { me } = (await call(name, "GET", "/api/me")).json()
  assert.equal(me.login, name)
  who[name].tag = me.tag
}
const writes = () => asked.filter((a) => a.isWrite)

const state = {
  repos: [{ name: OPEN, isPrivate: false }, { name: SECRET, isPrivate: true }, { name: FRIENDS }],
  updates: [OPEN, SECRET, FRIENDS].map((repo) => ({ repo, number: 1, title: `About ${repo}` })),
  closed: [OPEN, SECRET, FRIENDS].map((repo) => ({ repo, number: 2, title: `About ${repo}` })),
}
const pc = { headers: { authorization: `Bearer ${PUSH_KEY}` } }
const push = () => call("pc", "POST", "/api/push", { ...pc, body: { at: "2027-01-01T00:00:00Z", error: null, v: "1", state } })

before(async () => {
  site = new Miniflare(
    convertV4MiniflareOptions({
      modulesRoot: root,
      modules: files.map((path) => ({ type: "ESModule", path: `${root}/${path}`, contents: source[path] })),
      compatibilityDate: /"compatibility_date": "([\d-]+)"/.exec(readFileSync(`${root}/wrangler.jsonc`, "utf8"))[1],
      durableObjects: Object.fromEntries([["BOARD", "Board"], ["LOGIN", "Login"], ["RULES", "Rules"]].map(([name, className]) => [name, { className, useSQLite: true }])),
      bindings: { GITHUB_APP: "app", GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret of the app", SESSION_KEY: "a key", PUSH_KEY, OWNER_ID: String(PEOPLE.owner) },
      serviceBindings: { ASSETS: () => new Response("the page") },
      outboundService: gitHub,
    }),
  )
  await site.ready
  await push()
  await login("friend")
  await login("owner")
})
after(() => site?.dispose())
beforeEach(() => (asked = []))

// How each address is called. An address that is not here fails the first test.
const job = (repo) => ({ id: crypto.randomUUID(), tasks: [{ do: "title", repo, number: 1, title: "New" }] })
const CALLS = {
  "GET /api/state": ["/api/state"],
  "GET /api/issue": [`/api/issue?repo=${SECRET}&number=1`],
  "GET /api/history": ["/api/history"],
  "GET /api/login": ["/api/login"],
  "GET /api/login/done": ["/api/login/done?code=owner&state=made-up"],
  "GET /api/me": ["/api/me"],
  "POST /api/logout": ["/api/logout"],
  "GET /api/rules": ["/api/rules"],
  "PUT /api/rules": ["/api/rules", () => ({ v: "", rules: [] })],
  "POST /api/my/do": ["/api/my/do", () => job(SECRET)],
  "GET /api/github/*": [`/api/github/repos/${SECRET}/issues/1`],
  "POST /api/github/graphql": ["/api/github/graphql", () => ({ query: REPOS, variables: { login: "owner" } })],
  "POST /api/push": ["/api/push", () => ({ v: "2", state: { repos: [], updates: [], closed: [] } })],
  "PUT /api/history": ["/api/history?for=open&v=0123456789abcdef", () => ({})],
  "GET /api/live": ["/api/live"],
}
const every = (...kinds) => Object.entries(ROUTES).filter(([, kind]) => kinds.includes(kind)).map(([name]) => ({ name, method: name.split(" ")[0], path: CALLS[name][0], body: CALLS[name][1]?.() }))

test("every address is in the table and is called here", () => {
  assert.deepEqual(Object.keys(CALLS).sort(), Object.keys(ROUTES).sort())
  // Everybody may send these. Whatever else changes something needs a login, or the key of the PC.
  assert.deepEqual(Object.keys(ROUTES).filter((r) => ROUTES[r] === "all" && !r.startsWith("GET ")), ["POST /api/logout"])
  assert.deepEqual(Object.keys(ROUTES).filter((r) => ROUTES[r] === "pc"), ["POST /api/push", "PUT /api/history", "GET /api/live"])
})

test("the server has no GitHub token of its own", () => {
  const used = Object.entries(source).filter(([path]) => path.startsWith("worker/")).flatMap(([, text]) => [...text.matchAll(/\benv\.(\w+)/g)].map((m) => m[1]))
  assert.deepEqual([...new Set(used)].sort(), ["ASSETS", "BOARD", "GITHUB_APP", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "LOGIN", "OWNER_ID", "PUSH_KEY", "RULES", "SESSION_KEY"])
})

test("without a login nothing is changed and nothing private is shown", async () => {
  for (const headers of [{}, { cookie: "__Host-session=made.up" }, { cookie: "view=made-up", authorization: "Bearer made-up" }]) {
    for (const r of every("login", "pc")) {
      assert.equal((await call("nobody", r.method, r.path, { body: r.body, headers, tag: who.owner.tag })).status, 401, r.name)
      assert.deepEqual(asked, [], r.name)
    }
    for (const r of every("all")) {
      await call("nobody", r.method, r.path, { body: r.body, headers })
      assert.deepEqual(asked, [], r.name)
    }
  }
})

test("a login does not open what belongs to the PC", async () => {
  for (const name of ["friend", "owner"]) for (const r of every("pc")) assert.equal((await call(name, r.method, r.path, { body: r.body })).status, 401, r.name)
})

test("a page of an earlier login, and another site, change nothing", async () => {
  for (const r of every("login")) {
    for (const tag of [who.friend.tag, "", "made-up"]) assert.equal((await call("owner", r.method, r.path, { body: r.body, tag })).status, 409, r.name)
    assert.deepEqual(writes(), [], r.name)
  }
  for (const r of every("login", "all").filter((r) => r.method !== "GET"))
    for (const origin of ["https://elsewhere.test", "null", ""]) {
      assert.equal((await call("owner", r.method, r.path, { body: r.body, headers: { origin } })).status, 403, r.name)
      assert.deepEqual(asked, [], r.name)
    }
})

test("what is not in the table does not answer", async () => {
  const names = new Set(Object.keys(ROUTES))
  const paths = [...new Set(every("all", "login", "pc").map((r) => r.path)), "/api/do", "/api/unlock", "/api/my", "/api/my/do/x", "/api/"]
  for (const path of paths)
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const { pathname } = new URL(path, SITE)
      if (names.has(`${method} ${pathname}`) || (method === "GET" && pathname.startsWith("/api/github/"))) continue
      assert.equal((await call("owner", method, path, { ...pc, body: method === "GET" ? undefined : job(SECRET) })).status, 404, `${method} ${path}`)
      assert.deepEqual(asked, [], `${method} ${path}`)
    }
})

test("the numbers, the history and the page are the same for everybody, without anything private", async () => {
  await push()
  assert.equal((await call("pc", "PUT", "/api/history?for=open&v=0123456789abcdef", { ...pc, body: { repos: [{ name: OPEN }] } })).status, 200)
  for (const path of ["/api/state", "/api/history", "/", `/${SECRET}`]) {
    const [nobody, friend, owner] = [await call("nobody", "GET", path), await call("friend", "GET", path), await call("owner", "GET", path)]
    assert.equal(nobody.status, 200, path)
    assert.equal(friend.text, nobody.text, path)
    assert.equal(owner.text, nobody.text, path)
    assert.doesNotMatch(owner.text, PRIVATE.owner)
  }
  const shown = (await call("nobody", "GET", "/api/state")).json().state
  assert.deepEqual([shown.repos, shown.updates, shown.closed].map((l) => l.map((x) => x.repo ?? x.name)), [[OPEN], [OPEN], [OPEN]])
  for (const name of ["nobody", "friend", "owner"]) assert.equal((await call(name, "GET", `/api/issue?repo=${SECRET}&number=1`)).status, 404)
})

const TASK = {
  close: { number: 1, reason: "duplicate", of: 2 },
  reopen: { number: 1 },
  comment: { number: 1, body: "Hi" },
  editComment: { number: 1, comment: 55, body: "Hi" },
  deleteComment: { number: 1, comment: 55 },
  title: { number: 1, title: "New" },
  body: { number: 1, body: "New", mark: markOf("The text") },
  labels: { number: 1, add: ["bug"], remove: ["old"] },
  people: { number: 1, add: ["owner"], remove: ["friend"] },
  create: { title: "New", body: "", labels: [], people: [] },
  rerun: { run: 7 },
  renameLabel: { from: "bug", to: "Bug" },
}
const QUESTION = { me: null, repos: null, options: {}, runs: {}, comment: { number: 1, comment: 55 }, body: { number: 1 }, preview: { text: "Hi" }, refs: { words: "" }, templates: {} }

test("every kind of change runs only with the rights of who asks", async () => {
  assert.deepEqual(Object.keys(TASK).sort(), [...TASKS].sort())
  const change = async (name, kind, repo) => {
    const { status, json } = await call(name, "POST", "/api/my/do", { body: { id: crypto.randomUUID(), tasks: [{ do: kind, repo, ...TASK[kind] }] } })
    assert.equal(status, 200, kind)
    return json().results
  }
  for (const kind of TASKS) {
    for (const repo of [SECRET, OPEN]) {
      assert.ok((await change("friend", kind, repo))[0].error, `${kind} in ${repo}`)
      assert.deepEqual(writes(), [], `${kind} in ${repo}`)
    }
    for (const [name, repo] of [["owner", SECRET], ["owner", OPEN], ["friend", FRIENDS]]) {
      assert.equal((await change(name, kind, repo))[0].error, undefined, `${kind} in ${repo}`)
      assert.ok(writes().length, `${kind} in ${repo}`)
    }
  }
})

test("every question is answered only with what the one who asks may see", async () => {
  assert.deepEqual(Object.keys(QUESTION).sort(), [...QUESTIONS].sort())
  const ask = (name, what, repo) => call(name, "POST", "/api/my/do", { body: { ask: { what, ...(QUESTION[what] && { repo, ...QUESTION[what] }) } } })
  for (const what of QUESTIONS) {
    assert.equal((await ask("owner", what, SECRET)).status, 200, what)
    assert.equal((await ask("friend", what, FRIENDS)).status, 200, what)
    if (QUESTION[what]) assert.equal((await ask("friend", what, SECRET)).status, 422, what)
  }
  assert.deepEqual((await ask("friend", "repos")).json().map((r) => r.name), [FRIENDS])
})

test("GitHub is read with the login of who asks", async () => {
  for (const rest of ["issues/1", "issues/1/comments", "issues/comments"]) {
    const path = `/api/github/repos/${SECRET}/${rest}`
    assert.equal((await call("friend", "GET", path)).status, 404)
    const { status, text } = await call("owner", "GET", path)
    assert.equal(status, 200)
    assert.match(text, PRIVATE.owner)
  }
  const graphs = [{ query: REPOS, variables: { login: "owner" } }, { query: COMMENTS, variables: { ids: [`I ${SECRET}`] } }]
  for (const [method, path, body] of [["GET", "/api/github/search/issues?q=secret"], ...graphs.map((g) => ["POST", "/api/github/graphql", g])]) {
    assert.equal((await call("friend", method, path, { body })).status, 200)
    assert.match((await call("owner", method, path, { body })).text, PRIVATE.owner)
  }
  // Not even the owner gets more than the page needs through here.
  for (const path of ["/user/repos", "/user/emails", `/repos/${SECRET}`, `/repos/${SECRET}/contents/a`, `/repos/${SECRET}/issues/comments/55`, "/repos/../user"]) {
    assert.ok([403, 404].includes((await call("owner", "GET", `/api/github${path}`)).status), path)
    assert.deepEqual(asked, [], path)
  }
  assert.equal((await call("owner", "POST", "/api/github/graphql", { body: { query: "mutation { x }" } })).status, 403)
  assert.deepEqual(asked, [])
})

test("rules stay with their person, and the old ones go to their owner only", async () => {
  const space = await site.getDurableObjectNamespace("RULES")
  const old = { id: "old", text: `-repo:${SECRET}`, in: ["board"] }
  await space.get(space.idFromName("own")).write("", "", { v: "", rules: [old] })
  const read = async (name, board) => (await call(name, "GET", `/api/rules?board=${board}`)).json()
  for (const board of ["", "owner", "friend"]) assert.deepEqual((await read("friend", board)).rules, [], board)
  assert.deepEqual((await read("owner", "owner")).rules, [old])

  const mine = { id: "one", text: `repo:${FRIENDS}`, in: ["board"] }
  assert.equal((await call("friend", "PUT", "/api/rules?board=owner", { body: { v: "", rules: [mine] } })).status, 200)
  assert.deepEqual((await read("friend", "owner")).rules, [mine])
  assert.deepEqual((await read("owner", "owner")).rules, [old])
})

test("after the logout nothing is left of the login", async () => {
  assert.equal((await call("friend", "POST", "/api/logout")).status, 200)
  for (const r of every("login")) assert.equal((await call("friend", r.method, r.path, { body: r.body })).status, 401, r.name)
  assert.ok(![...tokens.values()].includes("friend"), "GitHub still knows the token")
  assert.equal((await call("owner", "GET", `/api/github/repos/${SECRET}/issues/1`)).status, 200)
})
