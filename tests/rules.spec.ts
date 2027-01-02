import { expect, type Locator, type Page, test } from "@playwright/test"

const DAY = 86_400_000
const at = new Date().toISOString()
const MINE = "acme/mine"
const OTHER = "acme/other"
const repos = [MINE, OTHER].map((name) => ({ name, url: `https://github.com/${name}`, isPrivate: name === OTHER, open: 3, updatedAt: at, opened: 0, closed: 0 }))
const issue = (repo: string, number: number, labels: string[], days = 1) => {
  const when = new Date(Date.now() - days * DAY).toISOString()
  return { repo, number, title: `Issue ${number}`, url: `https://github.com/${repo}/issues/${number}`, state: "OPEN", what: "opened", createdAt: when, updatedAt: when, closedAt: null, by: "someone", labels: labels.map((name) => ({ name, color: "0e8a16" })), comments: 0 }
}
const updates = [issue(MINE, 1, ["bug", "priority:high"]), issue(MINE, 2, ["area:web"]), issue(MINE, 3, ["area:web"], 30), issue(OTHER, 11, ["bug"]), issue(OTHER, 12, ["bug"]), issue(OTHER, 13, [])]
const minutes = (iso: string) => Math.floor(Date.parse(iso) / 60_000)
const past = { labels: [], repos: [MINE, OTHER].map((name) => ({ name, isPrivate: false, open: updates.filter((i) => i.repo === name).map((i) => [i.number, minutes(i.createdAt), [], minutes(i.updatedAt), 0, i.title]), closed: [] })) }

type Rule = { id: string; name?: string; text: string; in: string[]; off?: boolean }
const rule = (id: string, text: string, more: Partial<Rule> = {}): Rule => ({ id, text, in: ["board"], ...more })
const SOMEONE = { tag: "tag-1", login: "someone", picture: "", accounts: ["someone"] }
type Setup = { path?: string; width?: number; saved?: Rule[]; me?: object; server?: { v: string; rules: Rule[] }; onPut?: () => void }

// Two repos with three open issues each. Nothing reaches GitHub, and the server for the rules is made up too.
async function open(page: Page, baseURL: string, { path = "/", width = 1440, saved, me, server, onPut }: Setup = {}) {
  const asked: { method: string; login?: string }[] = []
  const site = { me }
  await page.setViewportSize({ width, height: 800 })
  await page.route("**/*", (route) => {
    const req = route.request()
    const { origin, pathname } = new URL(req.url())
    if (origin !== new URL(baseURL).origin) return route.abort()
    if (pathname === "/api/state") return route.fulfill({ json: { at: new Date().toISOString(), error: null, h: "1", v: "1-public", state: { repos, updates, closed: [] } } })
    if (pathname === "/api/history") return route.fulfill({ json: past })
    if (pathname === "/api/me" && me) return route.fulfill({ json: { can: true, me: site.me ?? null, manage: "" } })
    if (pathname === "/api/logout") {
      site.me = undefined
      return route.fulfill({ json: { ok: true } })
    }
    if (pathname === "/api/rules") {
      asked.push({ method: req.method(), login: req.headers()["x-login"] })
      if (!server || (me && !site.me)) return route.fulfill({ status: 404, body: "" })
      if (req.method() === "GET") return route.fulfill({ json: { of: "own", ok: true, v: server.v, rules: server.rules } })
      onPut?.()
      const sent = req.postDataJSON()
      const ok = sent.v === server.v
      if (ok) Object.assign(server, { v: `${Number(server.v) + 1}`, rules: sent.rules })
      return route.fulfill({ status: ok ? 200 : 412, json: { of: "own", ok, v: server.v, rules: server.rules } })
    }
    return pathname.startsWith("/api/") ? route.fulfill({ status: 404, body: "" }) : route.continue()
  })
  // Only once, so that a reload finds what the page saved.
  await page.addInitScript((rules) => {
    if (!rules || sessionStorage.getItem("ready")) return
    sessionStorage.setItem("ready", "1")
    localStorage.setItem("issues-rules", JSON.stringify({ "": { rules } }))
  }, saved)
  await page.goto(path)
  return asked
}

// The title of the page has the number of the whole board, and what its rules leave of the six.
const total = (page: Page, n: number) => expect(page).toHaveTitle(n === 6 ? "6 open issues" : `${n} of 6 open issues`)
const panel = (page: Page, name: string) => page.locator(`[data-sort-key="${name}"]`)
const row = (page: Page, key: string, name = "updates") => page.locator(`[data-panel="${name}"] [data-key="${key}"]`)
const rows = (page: Page, name = "updates") => page.locator(`[data-panel="${name}"] [data-key^="acme/"]`)
const chips = (inside: Page | Locator) => inside.locator("span[data-rule]")
const dialog = (page: Page) => page.getByRole("dialog")
const keptRules = (page: Page): Promise<Rule[]> => page.evaluate(() => JSON.parse(localStorage.getItem("issues-rules") ?? "{}")[""]?.rules ?? [])

async function choose(page: Page, of: Locator, does: string, what: RegExp, where = /whole board/) {
  await of.click({ button: "right" })
  await page.getByRole("menuitem", { name: does, exact: true }).click()
  await page.getByRole("menuitemradio", { name: where }).click()
  await page.getByRole("menuitem").filter({ hasText: what }).click()
}
async function asText(page: Page, text: string, name = "") {
  await page.getByRole("button", { name: "Rules", exact: true }).click()
  await dialog(page).getByRole("button", { name: "New rule" }).click()
  await dialog(page).getByRole("radio", { name: "Text" }).click()
  await dialog(page).getByRole("textbox", { name: "Rule as text" }).fill(text)
  if (name) await dialog(page).getByRole("textbox", { name: "Name", exact: true }).fill(name)
}

test("a right click hides a repo from the whole board, and it stays hidden", async ({ page, baseURL }) => {
  const asked = await open(page, baseURL!)
  await total(page, 6)
  await choose(page, row(page, OTHER, "repos"), "Hide this", /other\s*Repo$/)

  await expect(row(page, OTHER, "repos")).toHaveCount(0)
  await expect(rows(page)).toHaveCount(3)
  await total(page, 3)
  await expect(chips(page)).toHaveText("Repo is not other")
  await page.reload()
  await expect(rows(page)).toHaveCount(3)
  await total(page, 3)

  // A click turns the chip around, and the cross takes the rule away.
  await page.getByRole("button", { name: "Repo is not other", exact: true }).click()
  await expect(row(page, MINE, "repos")).toHaveCount(0)
  await expect(row(page, `${OTHER}#11`)).toBeVisible()
  await page.getByRole("button", { name: "Remove the rule Repo is other" }).click()
  await expect(rows(page)).toHaveCount(6)
  await total(page, 6)
  await page.getByRole("button", { name: "Undo" }).first().click()
  await expect(rows(page)).toHaveCount(3)
  // Somebody without a login keeps the rules in this browser.
  expect(asked).toEqual([])
})

test("only one label in one panel, and a click shows what is hidden", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await choose(page, row(page, `${MINE}#1`), "Show only this", /high\s*Priority$/, /^In /)
  await expect(rows(page)).toHaveCount(1)
  await expect(chips(panel(page, "updates"))).toHaveText("Priority is high")
  // The rest of the board stays as it was.
  await expect(rows(page, "repos")).toHaveCount(2)
  await total(page, 6)

  await panel(page, "updates").getByRole("button", { name: "5 hidden by 1 rule" }).click()
  await expect(rows(page)).toHaveCount(5)
  await expect(row(page, `${MINE}#1`)).toHaveCount(0)
  await panel(page, "updates").getByRole("button", { name: /go back/ }).click()
  await expect(rows(page)).toHaveCount(1)
})

test("Alt and a click in a filter leaves one out", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await page.getByRole("button", { name: "Filter by repo" }).click()
  await page.locator(`[cmdk-list] [data-key="${OTHER}"]`).click({ modifiers: ["Alt"] })
  await expect(page.locator(`[cmdk-list] [data-out="${OTHER}"]`)).toBeVisible()
  await expect(rows(page)).toHaveCount(3)
  await page.locator(`[cmdk-list] [data-out="${OTHER}"]`).click()
  await expect(rows(page)).toHaveCount(6)
  expect(await keptRules(page)).toEqual([])
})

test("the statistics follow the rules", async ({ page, baseURL }) => {
  await open(page, baseURL!, { path: "/stats", saved: [rule("one", `-repo:${OTHER}`)] })
  const number = page.getByText("Open now", { exact: true }).locator("xpath=following-sibling::p[1]")
  await expect(number).toHaveText("3")
  await page.getByRole("button", { name: "Remove the rule Repo is not other" }).click()
  await expect(number).toHaveText("6")
})

test("a rule as text gets a name, and can be turned off", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await asText(page, "label:bug OR updated:>7d", "Work")
  await expect(dialog(page).getByRole("status")).toHaveText("Shows 4 of 6 issues")
  await dialog(page).getByRole("button", { name: "Save" }).click()

  // The name is changed where it stands.
  await dialog(page).getByText("Work", { exact: true }).click()
  await page.keyboard.type("Today")
  await page.keyboard.press("Enter")
  await expect(dialog(page).getByRole("switch", { name: "Today" })).toBeChecked()
  await page.keyboard.press("Escape")
  await expect(dialog(page)).toHaveCount(0)
  await expect(chips(page)).toHaveText("Today")
  await expect(rows(page)).toHaveCount(4)
  await total(page, 4)

  await page.getByRole("button", { name: "Rules", exact: true }).click()
  await dialog(page).getByRole("switch", { name: "Today" }).click()
  await page.keyboard.press("Escape")
  await expect(chips(page)).toHaveCount(0)
  await expect(rows(page)).toHaveCount(6)
  expect(await keptRules(page)).toMatchObject([{ name: "Today", text: "label:bug OR updated:>7d", off: true }])
})

test("a mistake in the text is explained and not saved", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await asText(page, "(label:bug")
  await expect(dialog(page).getByRole("alert")).toHaveText("A closing bracket is missing.")
  await expect(dialog(page).getByRole("button", { name: "Save" })).toBeDisabled()
  await expect(dialog(page).getByRole("radio", { name: "Builder" })).toBeDisabled()
})

test("the builder makes the same rule as the text", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await page.getByRole("button", { name: "Rules", exact: true }).click()
  await dialog(page).getByRole("button", { name: "New rule" }).click()
  await dialog(page).getByRole("button", { name: "Choose: Repo" }).click()
  await page.locator(`[cmdk-list] [data-key="${OTHER}"]`).click()
  await dialog(page).getByRole("button", { name: "Back" }).click()
  await dialog(page).getByRole("combobox", { name: "How" }).click()
  await page.getByRole("option", { name: "is not", exact: true }).click()
  await expect(dialog(page).getByRole("status")).toHaveText("Shows 3 of 6 issues")

  await dialog(page).getByRole("button", { name: "Condition", exact: true }).click()
  await dialog(page).getByRole("button", { name: "Choose: Label" }).click()
  await page.locator('[cmdk-list] [data-key="bug"]').click()
  await dialog(page).getByRole("button", { name: "Back" }).click()
  await expect(dialog(page).getByRole("status")).toHaveText("Shows 1 of 6 issues")
  await dialog(page).getByRole("radio", { name: "Text" }).click()
  await expect(dialog(page).getByRole("textbox", { name: "Rule as text" })).toHaveValue(`-repo:${OTHER} label:bug`)
})

test("a rule of one panel is used in another one", async ({ page, baseURL }) => {
  await open(page, baseURL!, { saved: [rule("one", "label:bug", { name: "Bugs", in: ["closed"] })] })
  await expect(rows(page)).toHaveCount(6)
  await panel(page, "updates").getByRole("button", { name: /^Sort and filter/ }).click()
  await page.getByRole("button", { name: /^Rules/ }).last().click()
  await dialog(page).getByRole("button", { name: "Use here" }).click()
  await page.keyboard.press("Escape")
  await expect(rows(page)).toHaveCount(3)
  expect(await keptRules(page)).toEqual([rule("one", "label:bug", { name: "Bugs", in: ["closed", "updates"] })])
})

test("a link shows its rule first, and nothing changes before it is saved", async ({ page, baseURL }) => {
  await open(page, baseURL!, { path: "/#rule=label%3Abug&name=Bugs" })
  await expect(dialog(page).getByRole("heading", { name: "A shared rule" })).toBeVisible()
  await total(page, 6)
  expect(await keptRules(page)).toEqual([])
  expect(new URL(page.url()).hash).toBe("")
  await dialog(page).getByRole("button", { name: "Save" }).click()
  await expect(rows(page)).toHaveCount(3)
  await expect(chips(page)).toHaveText("Bugs")
})

test("a link that names a private repo is copied only after a warning", async ({ page, baseURL, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await open(page, baseURL!)
  const copied = () => page.evaluate(() => navigator.clipboard.readText())
  await page.evaluate(() => navigator.clipboard.writeText("nothing"))
  await asText(page, `-repo:${OTHER}`)
  await dialog(page).getByRole("button", { name: "Copy link" }).click()
  await expect(dialog(page).getByRole("alert")).toContainText(OTHER)
  expect(await copied()).toBe("nothing")
  await dialog(page).getByRole("button", { name: "Copy anyway" }).click()
  await expect.poll(copied).toBe(`${new URL(baseURL!).origin}/#rule=-repo%3Aacme%2Fother`)
  // A public one needs no question.
  await dialog(page).getByRole("textbox", { name: "Rule as text" }).fill(`-repo:${MINE}`)
  await dialog(page).getByRole("button", { name: "Copy link" }).click()
  await expect.poll(copied).toContain("acme%2Fmine")
})

test("somebody who is logged in has the same rules on every device", async ({ page, baseURL }) => {
  const server = { v: "1", rules: [rule("there", `-repo:${OTHER}`)] }
  let isFirst = true
  await open(page, baseURL!, {
    me: SOMEONE,
    server,
    // Another device is faster once.
    onPut: () => {
      if (isFirst) Object.assign(server, { v: "7", rules: [...server.rules, rule("late", "-label:area:web")] })
      isFirst = false
    },
  })
  await expect(chips(page)).toHaveText("Repo is not other")
  await expect(rows(page)).toHaveCount(3)

  await choose(page, row(page, `${MINE}#1`), "Hide this", /high\s*Priority$/)
  await expect.poll(() => server.rules.map((r) => r.text).sort()).toEqual(["-label:area:web", "-priority:high", `-repo:${OTHER}`])
  await expect(chips(page)).toHaveCount(3)

  // What another device took away is gone here too.
  Object.assign(server, { v: "20", rules: server.rules.filter((r) => r.id !== "late") })
  await page.reload()
  await expect(chips(page)).toHaveCount(2)
  await expect(rows(page)).toHaveCount(2)
})

test("rules go with the login", async ({ page, baseURL }) => {
  const asked = await open(page, baseURL!, { me: SOMEONE, server: { v: "1", rules: [rule("there", `-repo:${OTHER}`)] } })
  await expect(rows(page)).toHaveCount(3)
  expect(asked.at(-1)).toEqual({ method: "GET", login: "tag-1" })
  await page.getByRole("button", { name: "Account of someone" }).click()
  await page.getByRole("button", { name: "Log out" }).click()
  await expect(page.getByRole("button", { name: "Account of someone" })).toHaveCount(0)
  await expect(rows(page)).toHaveCount(6)
  expect(await keptRules(page)).toEqual([])
})

test.describe("on a phone", () => {
  test.use({ hasTouch: true })
  test("holding a repo hides it, with targets for a finger", async ({ page, baseURL }) => {
    await open(page, baseURL!, { width: 390 })
    const repo = row(page, OTHER, "repos")
    await repo.evaluate(async (el) => {
      const { x, y } = el.getBoundingClientRect()
      const send = (type: string, touches: Touch[]) => el.dispatchEvent(new TouchEvent(type, { touches, changedTouches: touches, bubbles: true, cancelable: true }))
      send("touchstart", [new Touch({ identifier: 1, target: el, clientX: x + 40, clientY: y + 20 })])
      await new Promise((done) => setTimeout(done, 600))
      send("touchend", [])
    })
    await dialog(page).getByRole("button", { name: "Hide this" }).click()
    await dialog(page).getByRole("radio", { name: "Whole board" }).click()
    const choice = dialog(page).getByRole("button").filter({ hasText: /other\s*Repo$/ })
    expect((await choice.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await choice.click()
    await expect(repo).toHaveCount(0)
    await total(page, 3)
    for (const button of await chips(page).first().getByRole("button").all()) {
      const { width, height } = (await button.boundingBox())!
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
    }
  })
})
