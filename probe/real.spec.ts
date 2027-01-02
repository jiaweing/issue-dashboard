import { expect, type Page, test } from "@playwright/test"
import { check, gitHub } from "../actions.mjs"

const headers = { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: "application/vnd.github+json" }
const repos = ["cli/cli", "vitejs/vite", "vercel/next.js", "microsoft/vscode", "oven-sh/bun", "tailwindlabs/tailwindcss", "withastro/astro", "facebook/react", "home-assistant/core", "jiaweing/issue-dashboard"]
const kinds: Record<string, RegExp> = {
  table: /^\s*\|?[ :|-]*-{3,}[ :|-]*\|[ :|-]*$/m, alert: /^> \[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/m, details: /<details/i, comment: /<!--/,
  tasks: /^\s*[-*] \[[ xX]\] /m, crlf: /\r\n/, picture: /!\[|<img/, code: /^```/m,
}
type One = { id: string; body: string; has: string[] }
async function tenOf() {
  const all: One[] = []
  for (const repo of repos) {
    const r = await fetch(`https://api.github.com/repos/${repo}/issues?state=all&per_page=100`, { headers })
    if (!r.ok) { console.log("skip", repo, r.status); continue }
    for (const i of await r.json()) if (i.body && i.body.length < 20_000) all.push({ id: `${repo}#${i.number}`, body: i.body, has: Object.keys(kinds).filter((k) => kinds[k].test(i.body)) })
  }
  const need = Object.fromEntries(Object.keys(kinds).map((k) => [k, 3]))
  const ten: One[] = []
  while (ten.length < 10) {
    const worth = (i: One) => i.has.reduce((n, k) => n + (need[k] > 0 ? 10 : 1), 0) - ten.filter((t) => t.id.split("#")[0] === i.id.split("#")[0]).length * 5
    const next = all.filter((i) => !ten.includes(i)).sort((a, b) => worth(b) - worth(a))[0]
    ten.push(next)
    for (const k of next.has) need[k]--
  }
  return ten
}

const at = new Date().toISOString()
// The live page, with a GitHub behind the shipped actions.mjs.
async function edit(page: Page, repo: string, number: number, send: Parameters<typeof gitHub>[0], typed: string) {
  const issue = { repo, number, title: "Title", url: `https://github.com/${repo}/issues/${number}`, state: "OPEN", what: "opened", createdAt: at, updatedAt: at, closedAt: null, by: "someone", labels: [], comments: 0 }
  const go = gitHub(send)
  const done: unknown[] = []
  await page.unrouteAll()
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === "/api/state") return route.fulfill({ json: { at: new Date().toISOString(), error: null, v: "1-own", state: { repos: [{ name: repo, url: "", isPrivate: false, open: 1, updatedAt: at, opened: 1, closed: 0 }], updates: [issue], closed: [] } } })
    if (url.pathname === "/api/issue") return route.fulfill({ json: { ...issue, html: "<p>The text</p>", total: 0, before: null, comments: [] } })
    if (url.pathname !== "/api/do") return route.fulfill({ status: 404, body: "" })
    const asked = check(route.request().postDataJSON())
    if (asked?.ask?.what === "me") return route.fulfill({ json: { me: "someone", picture: "" } })
    if (asked?.ask?.what === "repos") return route.fulfill({ json: [{ name: repo, isPrivate: false }] })
    if (asked?.ask?.what === "body") return route.fulfill({ json: await go.ask(asked.ask) })
    if (!asked?.job) return route.fulfill({ status: 400, body: "" })
    const results = []
    for (const task of asked.job.tasks) results.push((await go.write(task).catch((e) => ({ error: e.message }))) ?? {})
    done.push(...results)
    return route.fulfill({ json: { results } })
  })
  const ready = page.waitForResponse((r) => r.url().endsWith("/api/do") && !!r.request().postData()?.includes('"repos"'))
  await page.goto("/")
  await ready
  await page.keyboard.press("g")
  await page.keyboard.press("u")
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.key ?? "")).toBe(`${repo}#${number}`)
  await page.keyboard.press("Enter")
  const text = page.getByRole("textbox", { name: "Description" })
  const open = page.getByRole("button", { name: "Edit text" })
  // Opened and saved as it is.
  await open.click()
  await expect(text).toBeFocused()
  await page.getByRole("button", { name: "Save" }).click()
  await expect(text).toHaveCount(0)
  expect(done).toEqual([])
  await open.click()
  await expect(text).toBeFocused()
  await page.keyboard.press("Control+End")
  await page.keyboard.type(typed)
  await page.keyboard.press("Control+Enter")
  await expect.poll(() => done).toEqual([{}])
}
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } })

test("ten real issues", async ({ page }) => {
  const ten = await tenOf()
  let same = 0
  for (const one of ten) {
    const [repo, number] = one.id.split("#")
    let kept = one.body
    await edit(page, repo, Number(number), async (_, init) => {
      if (init.method === "PATCH") kept = JSON.parse(init.body!).body
      return json({ body: kept })
    }, " x")
    const isSame = kept === `${one.body} x`
    if (isSame) same++
    console.log("ROW", one.id, one.has.join("+"), isSame ? "same" : "CHANGED")
  }
  console.log("SUM", same, "of", ten.length)
  expect(same).toBe(10)
})

test("a real write on #18", async ({ page }) => {
  const [repo, number] = ["jiaweing/issue-dashboard", 18]
  const url = `https://api.github.com/repos/${repo}/issues/${number}`
  const read = async () => (await (await fetch(url, { headers })).json()).body as string
  const was = await read()
  try {
    await edit(page, repo, number, (path, init) => {
      if (path !== `/repos/${repo}/issues/${number}`) throw new Error(path)
      return fetch(`https://api.github.com${path}`, { ...init, headers: { ...init.headers, ...headers } })
    }, " x")
    const now = await read()
    console.log("REAL", now === `${was} x` ? "same" : "CHANGED", "crlf", was.includes("\r\n"))
    expect(now === `${was} x`).toBe(true)
  } finally {
    await fetch(url, { method: "PATCH", headers, body: JSON.stringify({ body: was }) })
    console.log("BACK", (await read()) === was)
  }
})
