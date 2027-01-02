import { expect, type Page, test } from "@playwright/test"

const at = new Date().toISOString()
const MINE = "acme/mine"
const OTHER = "acme/other"
const repos = [MINE, OTHER].map((name) => ({ name, url: `https://github.com/${name}`, isPrivate: false, open: 6, updatedAt: at, opened: 1, closed: 1 }))
const LABEL = { name: "area:web", color: "0e8a16" }
const issue = (repo: string, number: number) => ({ repo, number, title: `First words of ${number}`, url: `https://github.com/${repo}/issues/${number}`, state: "OPEN", what: "opened", createdAt: at, updatedAt: at, closedAt: null, by: "someone", labels: [LABEL], comments: 0 })
const updates = [1, 2, 3].flatMap((n) => [issue(MINE, n), issue(OTHER, n + 10)])
type Task = { do: string; title?: string; from?: string; to?: string }

// A board that may be changed in one of its two repos. Nothing reaches GitHub.
async function open(page: Page, baseURL: string, { path = "/", width = 1440, refuse = "" } = {}) {
  const tasks: Task[] = []
  const at = { refuse }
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
      tasks.push(...body.tasks)
      return route.fulfill({ json: { results: body.tasks.map(() => (at.refuse ? { error: at.refuse } : {})) } })
    }
    return url.pathname.startsWith("/api/") ? route.fulfill({ status: 404, body: "" }) : route.continue()
  })
  const ready = page.waitForResponse((r) => r.url().endsWith("/api/my/do") && !!r.request().postData()?.includes('"repos"'))
  await page.goto(path)
  await ready
  return { tasks, at }
}
const marked = (page: Page) => page.evaluate(() => getSelection()?.toString())
const edited = (page: Page) => page.locator("[data-edit]")
const titleOf = (page: Page) => page.getByRole("dialog").getByRole("heading").first().locator("[data-editable]")
const row = (page: Page, number = 1, repo = MINE) => page.locator(`[data-panel=updates] [data-key="${repo}#${number}"]`)
const note = (page: Page) => page.getByRole("status")

test("the title of an open issue", async ({ page, baseURL }) => {
  const { tasks } = await open(page, baseURL!, { path: `/${MINE}/1` })
  const title = titleOf(page)
  const before = await title.boundingBox()

  await title.click()
  expect(await marked(page)).toBe("First words of 1")
  const during = await title.boundingBox()
  expect(during).toEqual(before)
  // The second click sets the cursor, and a double click picks a word.
  await page.waitForTimeout(600)
  await title.click({ position: { x: 20, y: 10 } })
  expect(await marked(page)).toBe("")
  await page.waitForTimeout(600)
  await title.dblclick({ position: { x: 20, y: 10 } })
  expect((await marked(page))?.trim()).toBe("First")

  await page.keyboard.type("Other")
  await page.keyboard.press("Escape")
  await expect(title).toHaveText("First words of 1")
  await expect(page.getByRole("dialog")).toBeVisible()
  expect(tasks).toEqual([])

  await title.click()
  await page.keyboard.type("New title")
  await page.keyboard.press("Enter")
  await expect(title).toHaveText("New title")
  await expect.poll(() => tasks.map((t) => t.title)).toEqual(["New title"])
  await page.getByRole("button", { name: "Undo" }).first().click()
  await expect(title).toHaveText("First words of 1")
  await expect.poll(() => tasks.map((t) => t.title)).toEqual(["New title", "First words of 1"])
})

test("an empty title is not saved, and a click outside saves", async ({ page, baseURL }) => {
  const { tasks } = await open(page, baseURL!, { path: `/${MINE}/1` })
  const title = titleOf(page)
  await title.click()
  await page.keyboard.press("Delete")
  await page.keyboard.press("Enter")
  await expect(title).toHaveText("First words of 1")
  expect(tasks).toEqual([])
  await title.click()
  await page.keyboard.type("By a click")
  await page.getByText("Text", { exact: true }).click()
  await expect.poll(() => tasks.map((t) => t.title)).toEqual(["By a click"])
  await expect(edited(page)).toHaveCount(0)
})

test("the old title comes back when GitHub refuses", async ({ page, baseURL }) => {
  await open(page, baseURL!, { path: `/${MINE}/1`, refuse: "GitHub refused it: no" })
  const title = titleOf(page)
  await title.click()
  await page.keyboard.type("Refused")
  await page.keyboard.press("Enter")
  await expect(page.getByText("GitHub refused it: no").first()).toBeVisible()
  await expect(title).toHaveText("First words of 1")
})

test("without rights there is no edit", async ({ page, baseURL }) => {
  await open(page, baseURL!, { path: `/${OTHER}/11` })
  const title = page.getByRole("dialog").getByRole("heading").first()
  await expect(title).toHaveText("First words of 11")
  await title.click()
  await expect(edited(page)).toHaveCount(0)
  await expect(page.getByRole("dialog").locator("[data-editable]")).toHaveCount(0)
  expect(await title.locator("span").evaluate((el) => getComputedStyle(el).cursor)).not.toBe("text")
})

test("a card with F2, a double click and the menu", async ({ page, baseURL }) => {
  const { tasks } = await open(page, baseURL!)
  const card = row(page)
  await card.focus()
  await page.keyboard.press("F2")
  await expect(edited(page)).toHaveText("First words of 1")
  expect(await marked(page)).toBe("First words of 1")
  // Keys of the page and of the list belong to the text now.
  await page.keyboard.type("J k / words")
  await page.keyboard.press("Enter")
  await expect(card).toContainText("J k / words")
  await expect(card).toBeFocused()
  await expect(page.getByRole("dialog")).toHaveCount(0)

  const second = row(page, 2)
  await second.locator("[data-editable]").dblclick({ position: { x: 20, y: 8 } })
  await expect(edited(page)).toBeFocused()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  // The focus that the closed issue gives back must not end it.
  await page.waitForTimeout(900)
  await expect(edited(page)).toBeFocused()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("By a double click")
  await page.keyboard.press("Enter")
  await expect(second).toContainText("By a double click")

  const third = row(page, 3)
  await third.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Rename" }).click()
  await page.waitForTimeout(500)
  await expect(edited(page)).toBeFocused()
  await page.keyboard.type("By the menu")
  await page.keyboard.press("Enter")
  await expect(third).toContainText("By the menu")
  await expect.poll(() => tasks.map((t) => t.title)).toEqual(["J k / words", "By a double click", "By the menu"])

  await row(page, 11, OTHER).focus()
  await page.keyboard.press("F2")
  await expect(edited(page)).toHaveCount(0)
})

test("a label gets its new name in every issue of the repo", async ({ page, baseURL }) => {
  const mock = await open(page, baseURL!, { path: `/${MINE}/1` })
  const label = page.getByRole("dialog").locator("[data-editable]", { hasText: LABEL.name })
  await label.click()
  await expect(page.getByText("The new name shows in every issue of mine.")).toBeVisible()
  await page.keyboard.type("area:site")
  await page.keyboard.press("Enter")
  await expect.poll(() => mock.tasks).toEqual([{ do: "renameLabel", repo: MINE, from: "area:web", to: "area:site" }])
  await expect(page.getByRole("dialog").getByText("area:site")).toBeVisible()
  await page.getByRole("button", { name: "Next issue" }).click()
  await expect(page.getByRole("dialog").getByText("area:web")).toBeVisible()
  await page.getByRole("button", { name: "Next issue" }).click()
  await expect(page.getByRole("dialog").getByText("area:site")).toBeVisible()
  await page.getByRole("button", { name: "Undo" }).first().click()
  await expect.poll(() => mock.tasks.length).toBe(2)
  expect(mock.tasks[1]).toEqual({ do: "renameLabel", repo: MINE, from: "area:site", to: "area:web" })
  await expect(page.getByRole("dialog").getByText("area:web")).toBeVisible()

  mock.at.refuse = "The name is taken."
  await page.getByRole("dialog").locator("[data-editable]", { hasText: LABEL.name }).click()
  await page.keyboard.type("taken")
  await page.keyboard.press("Enter")
  await expect(page.getByText("The name is taken.").first()).toBeVisible()
  await expect(page.getByRole("dialog").getByText("area:web")).toBeVisible()
})

test("a saved board keeps its name", async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem("issues-boards", JSON.stringify(["octo+cat"])))
  await open(page, baseURL!)
  const show = async () => {
    await page.getByRole("button", { name: "Settings" }).click()
    await page.getByRole("button", { name: "Accounts" }).click()
  }
  await show()
  await page.getByRole("button", { name: "Rename octo, cat" }).click()
  await page.keyboard.type("Two friends")
  await page.keyboard.press("Enter")
  const link = page.locator("[data-board] a")
  await expect(link).toContainText("Two friends")
  await expect(link).toHaveAttribute("href", "/octo+cat")
  await expect(note(page).filter({ hasText: "Board renamed" })).toBeVisible()
  await page.reload()
  await show()
  await expect(link).toContainText("Two friends")
})

test.describe("with a finger", () => {
  test.use({ hasTouch: true, isMobile: true })
  test("the title and a card", async ({ page, baseURL }) => {
    const { tasks } = await open(page, baseURL!, { path: "/updates", width: 390 })
    const card = page.locator(`[data-key="${MINE}#1"]`).first()
    const box = (await card.boundingBox())!
    const touch = { identifier: 1, clientX: box.x + 80, clientY: box.y + 15 }
    await card.locator("[data-editable]").dispatchEvent("touchstart", { touches: [touch], changedTouches: [touch], targetTouches: [touch] })
    await page.getByRole("button", { name: "Rename" }).tap()
    await page.waitForTimeout(900)
    await expect(edited(page)).toBeFocused()
    await page.keyboard.type("By a finger")
    await page.keyboard.press("Enter")
    await expect(card).toContainText("By a finger")
    // A change that is still on its way goes on after a refresh, and then it would be here twice.
    await expect.poll(() => tasks.length).toBe(1)
    await page.waitForFunction(() => !localStorage.getItem("issues-jobs"))

    await card.dispatchEvent("touchend", { touches: [], changedTouches: [touch], targetTouches: [] })
    await page.goto(`/${MINE}/2`)
    await titleOf(page).tap()
    await expect(edited(page)).toBeFocused()
    await page.keyboard.type("On the phone")
    await page.keyboard.press("Enter")
    await expect(titleOf(page)).toHaveText("On the phone")
    await expect.poll(() => tasks.map((t) => t.title)).toEqual(["By a finger", "On the phone"])
  })

  test("a label and a saved board", async ({ page, baseURL }) => {
    await page.addInitScript(() => localStorage.setItem("issues-boards", JSON.stringify(["octo+cat"])))
    const { tasks } = await open(page, baseURL!, { path: `/${MINE}/1`, width: 390 })
    await page.getByRole("dialog").locator("[data-editable]", { hasText: LABEL.name }).tap()
    await expect(edited(page)).toBeFocused()
    await page.keyboard.type("area:site")
    await page.keyboard.press("Enter")
    await expect.poll(() => tasks).toEqual([{ do: "renameLabel", repo: MINE, from: "area:web", to: "area:site" }])
    await page.waitForFunction(() => !localStorage.getItem("issues-jobs"))

    await page.goto("/updates")
    await page.getByRole("button", { name: "Settings" }).tap()
    await page.getByRole("button", { name: "Accounts" }).tap()
    await page.getByRole("button", { name: "Rename octo, cat" }).tap()
    await expect(edited(page)).toBeFocused()
    await page.keyboard.type("Two friends")
    await page.keyboard.press("Enter")
    await expect(page.locator("[data-board] a")).toContainText("Two friends")
    await page.waitForTimeout(500)
  })
})
