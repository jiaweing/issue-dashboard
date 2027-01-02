import { expect, type Page, test } from "@playwright/test"

const MINUTE = 60_000
const DAY = 1440 * MINUTE
const NOW = new Date().toISOString()
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString()
const MINE = "acme/mine"
const OTHER = "acme/other"
type Made = { repo: string; number: number; title: string; label: string; by: string; people?: string[]; days: number; what?: string; isClosed?: boolean }
const made = ({ repo, number, title, label, by, people = [], days, what = "updated", isClosed = false }: Made) => ({
  ...{ repo, number, title, url: `https://github.com/${repo}/issues/${number}`, state: isClosed ? "CLOSED" : "OPEN", what: isClosed ? "closed" : what },
  ...{ createdAt: daysAgo(days + 1), updatedAt: isClosed ? NOW : daysAgo(days), closedAt: isClosed ? NOW : null, by, people, labels: [{ name: label, color: "0e8a16" }], comments: 0 },
})
// What the feed lists, and what only the history knows: two quiet issues and one of the many that were closed today.
const listed = [
  made({ repo: MINE, number: 1, title: "Crash at the start", label: "bug", by: "ann", days: 1 }),
  made({ repo: MINE, number: 2, title: "A page for sounds", label: "feature", by: "bob", people: ["cat"], days: 2 }),
  made({ repo: MINE, number: 3, title: "A wrong colour", label: "bug", by: "bob", days: 3, isClosed: true }),
  made({ repo: OTHER, number: 11, title: "Crash after saving", label: "bug", by: "ann", days: 4, what: "opened" }),
]
const quiet = [
  made({ repo: MINE, number: 4, title: "An old crash", label: "bug", by: "ann", days: 90 }),
  made({ repo: MINE, number: 5, title: "A faster list", label: "feature", by: "bob", people: ["cat"], days: 91 }),
  made({ repo: OTHER, number: 12, title: "More colours", label: "feature", by: "bob", days: 92 }),
  made({ repo: MINE, number: 6, title: "A crash that is gone", label: "bug", by: "ann", days: 5, isClosed: true }),
]
const repos = [
  { name: MINE, url: `https://github.com/${MINE}`, isPrivate: false, open: 4, updatedAt: NOW, opened: 0, closed: 2 },
  { name: OTHER, url: `https://github.com/${OTHER}`, isPrivate: false, open: 2, updatedAt: daysAgo(4), opened: 0, closed: 0 },
]
const [LABELS, PEOPLE] = [["bug", "feature"], ["ann", "bob", "cat"]]
const minutes = (iso: string) => Math.floor(Date.parse(iso) / MINUTE)
const all = [...listed, ...quiet]
const who = (i: (typeof all)[number]) => [PEOPLE.indexOf(i.by), i.people.map((p) => PEOPLE.indexOf(p))]
const past = {
  labels: LABELS,
  people: PEOPLE,
  repos: [MINE, OTHER].map((name) => ({
    name,
    isPrivate: false,
    open: all.filter((i) => i.repo === name && !i.closedAt).map((i) => [i.number, minutes(i.createdAt), [LABELS.indexOf(i.labels[0].name)], minutes(i.updatedAt), 0, i.title, ...who(i)]),
    closed: all.filter((i) => i.repo === name && i.closedAt).map((i) => [i.number, minutes(i.createdAt), [LABELS.indexOf(i.labels[0].name)], minutes(i.closedAt!), 0, i.title, ...who(i)]),
  })),
}

type Setup = { path?: string; width?: number; view?: object; rules?: string[]; panels?: object; me?: boolean }
async function open(page: Page, baseURL: string, { path = "/", width = 1440, view, rules = [], panels, me }: Setup) {
  await page.setViewportSize({ width, height: 844 })
  await page.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin !== new URL(baseURL).origin) return route.abort()
    if (pathname === "/api/state") return route.fulfill({ json: { at: new Date().toISOString(), error: null, h: "1", v: "1-public", state: { repos, updates: listed, closed: listed.filter((i) => i.closedAt) } } })
    if (pathname === "/api/history") return route.fulfill({ json: past })
    if (pathname === "/api/me" && me) return route.fulfill({ json: { can: true, me: { tag: "tag-1", login: "someone", picture: "", accounts: ["someone"] }, manage: "" } })
    return pathname.startsWith("/api/") ? route.fulfill({ status: 404, body: "" }) : route.continue()
  })
  await page.addInitScript(
    ([view, rules, panels]) => {
      if (sessionStorage.getItem("ready")) return
      sessionStorage.setItem("ready", "1")
      if (view) localStorage.setItem("issues-view", JSON.stringify(view))
      if (panels) localStorage.setItem("issues-panel-views", JSON.stringify(panels))
      localStorage.setItem("issues-rules", JSON.stringify({ "": { rules } }))
    },
    [view, rules.map((text, i) => ({ id: `rule-${i}`, text, in: ["board"] })), panels] as const,
  )
  await page.goto(path)
}

const headline = (page: Page) => page.getByRole("heading", { level: 1 })
// The numbers of the rows that are open, or closed.
const rows = (page: Page, panel: string, state: "Open" | "Closed") =>
  page.evaluate(
    ([panel, state]) =>
      [...document.querySelectorAll<HTMLElement>(`[data-panel="${panel}"] [data-key^="acme/"]`)]
        .filter((row) => [...row.querySelectorAll<HTMLElement>("[data-tip]")].some((el) => el.dataset.tip!.includes(`\n${state}`)))
        .map((row) => Number(row.dataset.key!.split("#")[1]))
        .sort((a, b) => a - b),
    [panel, state],
  )
// What the shown repos say, of the picked ones when there are some.
const inRepos = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>('[data-panel="repos"] [data-key^="acme/"]')]
    const picked = all.filter((row) => row.getAttribute("aria-pressed") === "true")
    return (picked.length ? picked : all).reduce((n, row) => n + Number(row.querySelector("[data-tip*=' today']")!.lastElementChild!.textContent), 0)
  })

const FILTERS: { name: string; view?: object; rules?: string[]; open: number[]; closed: number }[] = [
  { name: "a picked repo", view: { repos: [OTHER] }, open: [11, 12], closed: 0 },
  { name: "a search", view: { q: "crash" }, open: [1, 4, 11], closed: 1 },
  { name: "only changed today", view: { today: true }, open: [1, 2, 4, 5], closed: 2 },
  { name: "only opened", view: { kind: "opened" }, open: [11], closed: 0 },
  { name: "only still open", view: { kind: "OPEN" }, open: [1, 2, 4, 5, 11, 12], closed: 0 },
  { name: "a label", rules: ["label:bug"], open: [1, 4, 11], closed: 2 },
  { name: "a label that is left out", rules: ["-label:bug"], open: [2, 5, 12], closed: 0 },
  { name: "who opened it", rules: ["author:ann"], open: [1, 4, 11], closed: 1 },
  { name: "who it is assigned to", rules: ["assignee:cat"], open: [2, 5], closed: 0 },
  { name: "the state", rules: ["state:open"], open: [1, 2, 4, 5, 11, 12], closed: 0 },
  { name: "a repo that is left out", rules: [`-repo:${MINE}`], open: [11, 12], closed: 0 },
  { name: "a rule of several parts", rules: ["(label:bug OR assignee:cat) updated:>30d"], open: [4, 5], closed: 0 },
  { name: "all at once", view: { repos: [MINE], q: "crash" }, rules: ["label:bug", "author:ann"], open: [1, 4], closed: 1 },
]

for (const width of [1440, 390]) {
  const isPhone = width === 390
  const path = isPhone ? "/updates" : "/"
  const where = isPhone ? "on a phone" : "on a desktop"
  for (const { name, view, rules, open: left, closed } of FILTERS)
    test(`${where} the number at the top follows ${name}`, async ({ page, baseURL }) => {
      await open(page, baseURL!, { path, width, view, rules })
      await expect(headline(page)).toHaveText(`${left.length} of 6 open`)
      await expect(page).toHaveTitle(`${left.length} of 6 open issues`)
      await expect(page.locator(`header [data-tip^="0 opened today"][data-tip$="${closed} closed today"]`)).toBeVisible()
      await expect.poll(() => rows(page, "updates", "Open")).toEqual(left)
      if (!isPhone) {
        expect(await inRepos(page)).toBe(left.length)
        if (!view || !("kind" in view)) expect(await rows(page, "closed", "Closed")).toHaveLength(closed)
      }

      // On a phone the cross of the only filter does it.
      const clear = page.getByRole("button", { name: "Clear the filters" })
      await ((await clear.count()) ? clear : page.getByRole("button", { name: /^(Show all repos|Clear the search)/ })).click()
      await expect(headline(page)).toHaveText("6 open")
      await expect(page).toHaveTitle("6 open issues")
      await expect(clear).toHaveCount(0)
    })

  for (const [name, setup] of Object.entries({ "Only closed": { view: { kind: "closed" } }, "a rule for closed ones": { rules: ["state:closed"] } }))
    test(`${where} the number at the top counts the closed ones with ${name}`, async ({ page, baseURL }) => {
      await open(page, baseURL!, { path, width, ...setup })
      await expect(headline(page)).toHaveText("2 latest closes")
      await expect(page).toHaveTitle("2 latest closes")
      await expect.poll(() => rows(page, "updates", "Closed")).toEqual([3, 6])
      expect(await rows(page, "updates", "Open")).toEqual([])
      if (!isPhone) expect(await rows(page, "closed", "Closed")).toEqual([3, 6])
    })

  test(`${where} a filter of one panel leaves the number at the top alone`, async ({ page, baseURL }) => {
    await open(page, baseURL!, { path, width, panels: { updates: { labels: ["bug"] } } })
    await expect.poll(() => rows(page, "updates", "Open")).toEqual([1, 4, 11])
    await expect(headline(page)).toHaveText("6 open")
    await expect(page).toHaveTitle("6 open issues")
    await expect(page.getByRole("button", { name: "Clear the filters" })).toHaveCount(0)
  })

  test(`${where} the statistics have the same number at the top`, async ({ page, baseURL }) => {
    await open(page, baseURL!, { path: "/stats", width, view: { repos: [MINE] }, rules: ["label:bug"] })
    await expect(headline(page)).toHaveText("2 of 6 open")
    await expect(page.getByText("Open now", { exact: true }).locator("xpath=following-sibling::p[1]")).toHaveText("2")
    await page.getByRole("button", { name: "Clear the filters" }).click()
    await expect(headline(page)).toHaveText("6 open")
  })
}

test("cleared filters come back with Undo, and a rule stays on the list", async ({ page, baseURL }) => {
  await open(page, baseURL!, { view: { repos: [MINE], q: "crash" }, rules: ["label:bug"] })
  await expect(headline(page)).toHaveText("2 of 6 open")
  await page.getByRole("button", { name: "Clear the filters" }).click()
  await expect(headline(page)).toHaveText("6 open")
  await page.getByRole("button", { name: "Undo" }).first().click()
  await expect(headline(page)).toHaveText("2 of 6 open")

  await page.getByRole("button", { name: "Clear the filters" }).click()
  await page.getByRole("button", { name: "Rules", exact: true }).click()
  await expect(page.getByRole("dialog").getByRole("switch", { name: "Label is bug" })).not.toBeChecked()
})

test("a click on a repo changes the number at the top", async ({ page, baseURL }) => {
  await open(page, baseURL!, {})
  await expect(headline(page)).toHaveText("6 open")
  await page.locator(`[data-panel="repos"] [data-key="${OTHER}"]`).click()
  await expect(headline(page)).toHaveText("2 of 6 open")
})

test.describe("with a finger", () => {
  test.use({ hasTouch: true })
  test("the number fits next to the buttons, and the cross is large enough", async ({ page, baseURL }) => {
    await open(page, baseURL!, { path: "/updates", width: 390, rules: ["label:bug"], me: true })
    await expect(headline(page)).toHaveText("3 of 6 open")
    const [word, status] = await Promise.all([headline(page).getByText("of 6 open").boundingBox(), page.getByRole("status").first().locator("xpath=..").boundingBox()])
    expect(word!.x + word!.width).toBeLessThanOrEqual(status!.x)
    const clear = (await page.getByRole("button", { name: "Clear the filters" }).boundingBox())!
    expect(Math.min(clear.width, clear.height)).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })
})
