import { expect, type Page, test } from "@playwright/test"

const at = new Date().toISOString()
const MINE = "acme/mine"
const OTHER = "acme/other"
const repos = [MINE, OTHER].map((name) => ({ name, url: `https://github.com/${name}`, isPrivate: false, open: 6, updatedAt: at, opened: 1, closed: 1 }))
const LABELS = ["bug", "priority:high", "priority:low", "type:feature"].map((name) => ({ name, color: "0e8a16" }))
const issue = (repo: string, number: number) => ({ repo, number, title: `First words of ${number}`, url: `https://github.com/${repo}/issues/${number}`, state: "OPEN", what: "opened", createdAt: at, updatedAt: at, closedAt: null, by: "someone", labels: [LABELS[2]], comments: 0 })
const updates = [1, 2, 3, 4].map((n) => issue(MINE, n)).concat(issue(OTHER, 11))
type Task = { do: string; number?: number; body?: string; add?: string[]; remove?: string[] }

// A board that may be changed in one of its two repos. Nothing reaches GitHub.
async function open(page: Page, baseURL: string, { path = "/", width = 1440 } = {}) {
  const tasks: Task[] = []
  await page.setViewportSize({ width, height: 800 })
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(baseURL).origin) return route.abort()
    if (url.pathname === "/api/me") return route.fulfill({ json: { can: true, me: { tag: "tag-1", login: "someone", picture: "", accounts: ["someone"] }, manage: "" } })
    if (url.pathname === "/api/state") return route.fulfill({ json: { at: new Date().toISOString(), error: null, v: "1-public", state: { repos, updates, closed: [] } } })
    if (url.pathname === "/api/issue") {
      const found = updates.find((i) => i.repo === url.searchParams.get("repo") && String(i.number) === url.searchParams.get("number"))!
      return route.fulfill({ json: { ...found, html: "<p>Text</p>", total: 0, before: null, comments: [] } })
    }
    if (url.pathname === "/api/my/do") {
      const body = route.request().postDataJSON()
      if (body.ask?.what === "me") return route.fulfill({ json: { me: "someone" } })
      if (body.ask?.what === "repos") return route.fulfill({ json: [{ name: MINE, isPrivate: false }] })
      if (body.ask?.what === "options") return route.fulfill({ json: { labels: LABELS, people: ["someone", "another"] } })
      tasks.push(...body.tasks)
      return route.fulfill({ json: { results: body.tasks.map(() => ({})) } })
    }
    return url.pathname.startsWith("/api/") ? route.fulfill({ status: 404, body: "" }) : route.continue()
  })
  const ready = page.waitForResponse((r) => r.url().endsWith("/api/my/do") && !!r.request().postData()?.includes('"repos"'))
  await page.goto(path)
  await ready
  await expect(page.locator("[data-list] [data-key^=acme]").first()).toBeAttached()
  return { tasks }
}
const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.key ?? "")
const panel = (page: Page) => page.evaluate(() => document.activeElement?.closest<HTMLElement>("[data-list]")?.dataset.panel ?? "")
const shown = (page: Page) => page.locator("[data-issue]")
async function press(page: Page, ...keys: string[]) {
  for (const key of keys) await page.keyboard.press(key)
}

test("find, open, comment, label, close and go on without the mouse", async ({ page, baseURL }) => {
  const { tasks } = await open(page, baseURL!)
  await press(page, "g", "u")
  await expect.poll(() => panel(page)).toBe("updates")

  await press(page, "/")
  const field = page.getByRole("textbox", { name: /^Filter / })
  await expect(field).toBeFocused()
  await page.keyboard.type("words mine")
  await expect(page.locator("[data-panel=updates] [data-key]")).toHaveCount(4)
  await press(page, "Enter")
  await expect.poll(() => focused(page)).toBe(`${MINE}#1`)
  await press(page, "j")
  expect(await focused(page)).toBe(`${MINE}#2`)

  await press(page, "Enter")
  await expect(shown(page)).toContainText("First words of 2")
  await press(page, "r")
  const box = page.getByRole("textbox", { name: "Comment" })
  await expect(box).toBeFocused()
  // Letters are text in here.
  await page.keyboard.type("clsx jk?")
  await expect(box).toHaveValue("clsx jk?")
  await press(page, "ControlOrMeta+Enter")
  await expect.poll(() => tasks).toMatchObject([{ do: "comment", number: 2, body: "clsx jk?" }])

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await press(page, "p")
  await expect(page.getByRole("dialog", { name: /^Priority of/ })).toBeVisible()
  await expect(page.getByRole("option", { name: /high/ })).toBeVisible()
  await page.keyboard.type("high")
  await press(page, "Enter")
  await expect.poll(() => tasks.at(-1)).toMatchObject({ do: "labels", number: 2, add: ["priority:high"], remove: ["priority:low"] })

  await expect(page.getByRole("dialog", { name: /^Priority of/ })).toHaveCount(0)
  await press(page, "s")
  const done = page.getByRole("button", { name: "Completed" })
  await expect(done).toBeVisible()
  for (let n = 0; n < 6 && !(await done.evaluate((el) => el === document.activeElement)); n++) await press(page, "Tab")
  await press(page, "Enter")
  await expect.poll(() => tasks.at(-1)).toMatchObject({ do: "close", number: 2 })
  await expect(done).toHaveCount(0)

  await press(page, "j")
  await expect(shown(page)).toContainText("First words of 3")
  await press(page, "Escape")
  await expect(shown(page)).toHaveCount(0)
  await expect.poll(() => focused(page)).toBe(`${MINE}#3`)
})

test("the list behind ? shows every key and finds it by other words", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await press(page, "?")
  const rows = page.locator("[data-shortcut]")
  await expect(rows.first()).toBeVisible()
  const ids = await rows.evaluateAll((all) => all.map((row) => (row as HTMLElement).dataset.shortcut))
  for (const id of ["commands", "find", "toStats", "next", "left", "peek", "back", "pick", "pickTo", "create", "rename", "reply", "assign", "labels", "priority", "type", "state", "undo", "copy", "github", "send", "movePanel"]) expect(ids).toContain(id)
  await page.getByRole("textbox", { name: "Search shortcuts" }).fill("urgent")
  await expect(rows).toHaveCount(1)
  // The page behind it stays as it is.
  await press(page, "Escape")
  await expect(rows).toHaveCount(0)

  await press(page, "ControlOrMeta+k")
  await page.keyboard.type("hotkeys")
  const command = page.getByRole("option", { name: /Keyboard shortcuts/ })
  await expect(command).toContainText("?")
  await press(page, "Enter")
  await expect(rows.first()).toBeVisible()
})

test("nothing happens behind a window or without a card", async ({ page, baseURL }) => {
  const { tasks } = await open(page, baseURL!)
  await press(page, "l")
  await expect(page.getByRole("status").filter({ hasText: "Go to an issue first" })).toBeVisible()
  await press(page, "g", "u")
  await expect.poll(() => focused(page)).toBe(`${MINE}#1`)
  await press(page, "l")
  await expect(page.getByRole("dialog", { name: /^Labels of/ })).toBeVisible()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await press(page, "j", "x", "s")
  await expect(page.getByRole("dialog")).toHaveCount(1)
  await press(page, "Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect.poll(() => focused(page)).toBe(`${MINE}#1`)
  expect(tasks).toEqual([])
})

test("selecting, panels and one step back", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await press(page, "g", "u")
  await expect.poll(() => focused(page)).toBe(`${MINE}#1`)
  const bar = page.getByRole("button", { name: "Clear selection" })
  await press(page, "x", "j", "j", "Shift+X")
  await expect(bar).toBeVisible()
  await expect(page.getByText("3 selected")).toBeVisible()
  await press(page, "Escape")
  await expect(bar).toHaveCount(0)
  expect(await focused(page)).toBe(`${MINE}#3`)

  await press(page, "ArrowLeft")
  await expect.poll(() => panel(page)).toBe("repos")
  await press(page, "Shift+L")
  await expect.poll(() => panel(page)).toBe("updates")
})

test("the pages on a phone with a keyboard", async ({ page, baseURL }) => {
  await open(page, baseURL!, { width: 390 })
  await press(page, "g", "u")
  await expect(page).toHaveURL(/\/updates$/)
  await expect.poll(() => focused(page)).toBe(`${MINE}#1`)
  // The focus came while the page was still sliding, and it slides all the way.
  const left = async () => (await page.locator("[data-panel=updates] [data-key]").first().boundingBox())?.x ?? -1
  await expect.poll(async () => Math.abs((await left()) - 12) <= 12).toBe(true)
  await press(page, "j")
  await expect.poll(() => focused(page)).toBe(`${MINE}#2`)
  await press(page, "g", "r")
  await expect.poll(() => panel(page)).toBe("repos")
})
