import { expect, test } from "@playwright/test"
import { kindOfLink, kindOfPage } from "../src/lib/count"

const SITE = "https://issues.jiaweing.com"
const SECRET = /secret|hidden|4711/

test("a page is counted by its kind", () => {
  for (const [path, kind] of Object.entries({
    "/": "/",
    "/updates": "/updates",
    "/closed/": "/closed",
    "/stats": "/stats",
    "/secret": "/account",
    "/secret+hidden/closed": "/account/closed",
    "/secret/hidden/4711": "/issue",
    "/secret/hidden": "/issue",
    "/secret/updates/4711": "/issue",
  }))
    expect(kindOfPage(path), path).toBe(kind)
})

test("a link is counted by its kind", () => {
  for (const [address, kind] of Object.entries({
    "/secret": "",
    "mailto:secret@hidden.com": "",
    [`${SITE}/secret`]: "",
    "https://github.com/secret": "GitHub: person",
    "https://github.com/secret/hidden": "GitHub: repo",
    "https://github.com/secret/hidden/issues/4711": "GitHub: issue",
    "https://github.com/secret/hidden/pull/4711": "GitHub: pull request",
    "https://github.com/secret/hidden/actions": "GitHub: Actions",
    "https://github.com/secret/hidden/blob/main/secret": "GitHub: other",
    "https://github.com/secret/hidden/constructor": "GitHub: other",
    "https://secret.example/hidden": "Other site",
  }))
    expect(kindOfLink(address, SITE), address).toBe(kind)
})

// The built page under its real address, with a made-up board. Nothing reaches the counter.
for (const robot of [false, true])
  test(robot ? "robots are not counted" : "the page sends only kinds", async ({ page, baseURL }) => {
    test.skip(!!process.env.BASE_URL, "needs the new build")
    const at = new Date().toISOString()
    const issue = { repo: "secret/hidden", number: 4711, title: "secret", url: "https://github.com/secret/hidden/issues/4711", state: "OPEN", what: "opened", createdAt: at, updatedAt: at, closedAt: null, by: "secret", labels: [], comments: 0 }
    const repos = [{ name: "secret/hidden", url: "https://github.com/secret/hidden", isPrivate: true, open: 1, updatedAt: at, opened: 1, closed: 0 }]
    const sent: string[] = []
    if (!robot) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }))
    await page.context().route("**/*", async (route) => {
      const url = new URL(route.request().url())
      if (url.host === "data.amajor.ai") {
        sent.push(route.request().postData() ?? "")
        return route.fulfill({ status: 202, body: "ok", headers: { "Access-Control-Allow-Origin": "*" } })
      }
      if (url.origin !== SITE) return route.abort()
      if (url.pathname === "/api/state") return route.fulfill({ json: { at, error: null, v: "1-public", state: { repos, updates: [issue], closed: [] } } })
      if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 404, body: "" })
      // The page may be gone before a file of it arrives.
      await route.fetch({ url: baseURL + url.pathname }).then((response) => route.fulfill({ response })).catch(() => {})
    })
    await page.goto(`${SITE}/`)
    await page.locator("[data-panel=updates] [data-key^=secret]").first().click()
    await expect(page).toHaveURL(/4711$/)
    await page.getByRole("link", { name: "Open on GitHub" }).first().click()
    await page.goBack()
    if (robot) {
      await page.waitForTimeout(500)
      return expect(sent).toEqual([])
    }
    await expect.poll(() => sent.length).toBe(4)
    const all = sent.map((s) => JSON.parse(s))
    expect(all.map((s) => [s.n, s.u, s.p?.url])).toEqual([
      ["pageview", `${SITE}/`, undefined],
      ["pageview", `${SITE}/issue`, undefined],
      ["Outbound Link: Click", `${SITE}/issue`, "GitHub: issue"],
      ["pageview", `${SITE}/`, undefined],
    ])
    expect(sent.join()).not.toMatch(SECRET)
  })
