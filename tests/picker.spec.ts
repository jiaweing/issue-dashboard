import { expect, type Locator, type Page, test } from "@playwright/test"

const at = new Date().toISOString()
const OPEN: Record<string, number> = { "acme/one": 1, "acme/two": 2, "acme/three": 3, "titantf/.github": 9, "titantf/games": 4, "titantf/titan": 5, "zoo/apes": 1, "zoo/bees": 1 }
const NAMES = Object.keys(OPEN)
const repos = NAMES.map((name) => ({ name, url: `https://github.com/${name}`, isPrivate: false, open: OPEN[name], updatedAt: at, opened: 1, closed: 0 }))
const LABELS = ["bug", "docs", "later", "area:web", "area:game", "priority:high", "priority:low"].map((name) => ({ name, color: "0e8a16" }))
const issue = (repo: string, number: number, title: string) => ({ repo, number, title, url: `https://github.com/${repo}/issues/${number}`, state: "OPEN", what: "opened", createdAt: at, updatedAt: at, closedAt: null, by: "friend", labels: [], comments: 0 })
const updates = [issue("acme/one", 1, "The door is stuck"), issue("acme/two", 2, "A window for the roof"), issue("zoo/bees", 3, "Honey is missing")]
const me = { tag: "tag-1", login: "someone", picture: "", accounts: ["someone"] }

// A board with repos of three owners that may all be changed. Nothing reaches GitHub.
async function open(page: Page, baseURL: string, width = 1440) {
  const site: { me: object | null } = { me }
  await page.setViewportSize({ width, height: 800 })
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(baseURL).origin) return route.abort()
    if (url.pathname === "/api/state") return route.fulfill({ json: { at: new Date().toISOString(), error: null, v: "1-public", state: { repos, updates, closed: [] } } })
    if (url.pathname === "/api/me") return route.fulfill({ json: { can: true, me: site.me, manage: "" } })
    if (url.pathname === "/api/logout") {
      site.me = null
      return route.fulfill({ json: { ok: true } })
    }
    if (url.pathname === "/api/issue") {
      const found = updates.find((i) => i.repo === url.searchParams.get("repo") && String(i.number) === url.searchParams.get("number"))
      return found ? route.fulfill({ json: { ...found, html: "<p>Text</p>", total: 0, before: null, comments: [] } }) : route.fulfill({ status: 404, body: "" })
    }
    if (url.pathname !== "/api/my/do") return url.pathname.startsWith("/api/") ? route.fulfill({ status: 404, body: "" }) : route.continue()
    const answers: Record<string, unknown> = { me: { me: "someone" }, repos: NAMES.map((name) => ({ name, isPrivate: false })), options: { labels: LABELS, people: ["someone", "another"] }, templates: [] }
    const { ask, tasks } = route.request().postDataJSON()
    return route.fulfill({ json: ask ? (answers[ask.what] ?? {}) : { results: tasks.map(() => ({})) } })
  })
  await ready(page, () => page.goto("/"))
}
async function ready(page: Page, go: () => Promise<unknown>) {
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/my/do") && !!r.request().postData()?.includes('"repos"'))
  await go()
  await answer
  await expect(page.locator("[data-list] [data-key^=acme]").first()).toBeAttached()
}
const form = (page: Page) => page.getByRole("dialog", { name: "New issue", exact: true })
const list = (page: Page) => page.getByRole("dialog", { name: "New issue in" })
// The headings with the rows under them.
const groups = (at: Locator) =>
  at.locator("[cmdk-group]").evaluateAll((all) => all.map((g) => [g.querySelector("[cmdk-group-heading]")?.textContent ?? "", ...[...g.querySelectorAll<HTMLElement>("[data-name]")].map((r) => r.dataset.name!)].join(" ")))
const row = (at: Locator, name: string) => at.locator(`[data-name="${name}"]`)

test("recent repos come first, then pinned ones, then the others by owner", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await page.keyboard.press("c")
  const search = list(page).getByRole("combobox", { name: "Search repos" })
  await expect(search).toBeFocused()
  const byOwner = ["acme acme/one acme/three acme/two", "titantf titantf/.github titantf/games titantf/titan", "zoo zoo/apes zoo/bees"]
  await expect.poll(() => groups(list(page))).toEqual(byOwner)

  // Two that are found as well: the one with more open issues first.
  await search.fill("titantf")
  await expect(list(page).getByRole("option")).toHaveText([/^\.github/, /^titan/, /^games/])
  await search.fill("bee")
  await expect(row(list(page), "zoo/bees").locator("mark")).toHaveText("bee")
  await page.keyboard.press("Enter")
  await expect(form(page).getByRole("button", { name: /^Repo/ })).toContainText("bees")
  for (const name of ["games", "two"]) {
    await form(page).getByRole("button", { name: /^Repo/ }).click()
    await search.fill(name)
    await page.keyboard.press("Enter")
  }
  await form(page).getByRole("button", { name: /^Repo/ }).click()
  await expect.poll(async () => (await groups(list(page)))[0]).toBe("Recent acme/two titantf/games zoo/bees")
  // The one that was used last wins over more open issues.
  await search.fill("titantf")
  await expect(list(page).getByRole("option").first()).toHaveText(/^games/)
  await search.fill("")

  // With the mouse and with the keys.
  await row(list(page), "zoo/apes").hover()
  await list(page).getByRole("button", { name: "Pin apes" }).click()
  await expect.poll(async () => (await groups(list(page))).slice(0, 2)).toEqual(["Recent acme/two titantf/games zoo/bees", "Pinned zoo/apes"])
  await row(list(page), "titantf/games").hover()
  await page.keyboard.press("ControlOrMeta+d")
  await expect.poll(async () => (await groups(list(page))).slice(0, 2)).toEqual(["Recent acme/two zoo/bees", "Pinned zoo/apes titantf/games"])
  await row(list(page), "acme/two").hover()
  await page.keyboard.press("Delete")
  await expect.poll(async () => (await groups(list(page)))[0]).toBe("Recent zoo/bees")

  // It is there again after a reload, and in the filter of the board too.
  await ready(page, () => page.reload())
  await page.getByRole("button", { name: "Filter by repo" }).click()
  const filter = page.locator("[data-slot=popover-content]")
  await expect.poll(async () => (await groups(filter)).filter((g) => /^(Recent|Pinned)/.test(g))).toEqual(["Recent zoo/bees", "Pinned zoo/apes titantf/games"])
  await filter.getByRole("button", { name: "Clear recent" }).click()
  await expect.poll(async () => (await groups(filter)).filter((g) => /^(Recent|Pinned)/.test(g))).toEqual(["Pinned zoo/apes titantf/games"])
})

test("labels that were chosen last are offered again", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await page.keyboard.press("c")
  await row(list(page), "acme/one").click()
  // The one that is chosen already counts too.
  await form(page).getByRole("button", { name: /^Repo/ }).click()
  await list(page).getByRole("button", { name: "Clear recent" }).click()
  await row(list(page), "acme/one").click()
  await form(page).getByRole("button", { name: /^Repo/ }).click()
  await expect.poll(async () => (await groups(list(page)))[0]).toBe("Recent acme/one")
  await list(page).getByRole("button", { name: "Back" }).click()
  await form(page).getByRole("button", { name: /^Labels/ }).click()
  const labels = page.getByRole("dialog", { name: "Labels" })
  await row(labels, "later").click()
  // Nothing moves under the pointer while the list is open.
  await expect(labels.getByText("Recent", { exact: true })).toHaveCount(0)
  await labels.getByRole("button", { name: "Back" }).click()
  await form(page).getByRole("button", { name: /^Labels/ }).click()
  await expect.poll(async () => (await groups(labels))[0]).toBe("Recent later")
})

test("Ctrl K knows what was opened and searched last, until the logout", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  const menu = page.getByRole("dialog", { name: "Commands" })
  const search = menu.getByRole("combobox")
  await page.keyboard.press("ControlOrMeta+k")
  await expect(menu.getByText("Recently opened")).toHaveCount(0)
  await search.fill("honey")
  await expect(menu.getByRole("option").first()).toContainText("Honey is missing")
  await page.keyboard.press("Enter")
  await expect(page.locator("[data-issue]")).toContainText("Honey is missing")
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-issue]")).toHaveCount(0)

  await page.keyboard.press("ControlOrMeta+k")
  await expect.poll(async () => (await groups(menu)).slice(0, 2)).toEqual(["Recently opened zoo/bees#3", "Recent searches honey"])
  await row(menu, "honey").click()
  await expect(search).toHaveValue("honey")
  await search.fill("")
  // A repo with that name comes before a command or an issue that only has the word in it.
  await search.fill("titan")
  await expect(menu.getByRole("option").first()).toContainText("titantf/titan")
  await search.fill("")
  await row(menu, "honey").hover()
  await page.keyboard.press("Delete")
  await expect(menu.getByText("Recent searches")).toHaveCount(0)
  await page.keyboard.press("Escape")

  const kept = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("issues-memory")))
  expect(await kept()).toEqual(["issues-memory:someone"])
  await page.getByRole("button", { name: "Account of someone" }).click()
  await page.getByRole("button", { name: "Log out" }).click()
  await expect(page.getByRole("button", { name: "Account of someone" })).toHaveCount(0)
  expect(await kept()).toEqual([])
})

test("on a phone every button of a row fits a finger", async ({ page, baseURL }) => {
  await open(page, baseURL!, 390)
  await page.evaluate(() => localStorage.setItem("issues-memory:someone", JSON.stringify({ repo: { recent: [{ id: "acme/two" }], pinned: [{ id: "zoo/apes" }] } })))
  await ready(page, () => page.reload())
  await page.keyboard.press("c")
  await expect.poll(async () => (await groups(list(page))).slice(0, 2)).toEqual(["Recent acme/two", "Pinned zoo/apes"])
  for (const name of ["Remove two from recent", "Pin two", "Unpin apes"]) {
    const size = (await list(page).getByRole("button", { name }).boundingBox())!
    expect(Math.round(Math.min(size.width, size.height))).toBeGreaterThanOrEqual(44)
    expect(size.x + size.width).toBeLessThanOrEqual(390)
  }
  await list(page).getByRole("button", { name: "Remove two from recent" }).click()
  await expect.poll(async () => (await groups(list(page)))[0]).toBe("Pinned zoo/apes")
})
