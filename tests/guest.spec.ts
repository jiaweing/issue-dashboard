import { expect, type Page, test } from "@playwright/test"

const at = new Date().toISOString()
const REPO = "acme/open"
const repos = [{ name: REPO, url: `https://github.com/${REPO}`, isPrivate: false, open: 3, updatedAt: at, opened: 1, closed: 0 }]
const issue = (number: number) => ({ repo: REPO, number, title: `First words of ${number}`, url: `https://github.com/${REPO}/issues/${number}`, state: "OPEN", what: "opened", createdAt: at, updatedAt: at, closedAt: null, by: "someone", labels: [{ name: "bug", color: "0e8a16" }], comments: 0 })
const updates = [1, 2, 3].map(issue)
const me = { tag: "tag-1", login: "friend", picture: "", accounts: ["friend"] }

// The board as somebody sees it who is not logged in. `sent` has every request that is more than reading.
async function open(page: Page, baseURL: string, { path = "/", width = 1440 } = {}) {
  const sent: string[] = []
  const site: { me: object | null } = { me: null }
  await page.setViewportSize({ width, height: 800 })
  await page.route("**/*", (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== new URL(baseURL).origin) {
      if (req.method() !== "GET" && url.hostname.endsWith("github.com")) sent.push(`${req.method()} ${url.hostname}`)
      return route.abort()
    }
    if (req.method() !== "GET") sent.push(`${req.method()} ${url.pathname}`)
    if (url.pathname === "/api/me") return route.fulfill({ json: { can: true, me: site.me, manage: "" } })
    if (url.pathname === "/api/state") return route.fulfill({ json: { at: new Date().toISOString(), error: null, v: "1-public", state: { repos, updates, closed: [] } } })
    if (url.pathname === "/api/issue") return route.fulfill({ json: { ...issue(Number(url.searchParams.get("number"))), html: "<p>The text of it</p>", total: 0, before: null, comments: [] } })
    if (url.pathname === "/api/login") {
      // GitHub says yes at once.
      site.me = me
      return route.fulfill({ status: 302, headers: { location: "/#in" } })
    }
    return url.pathname.startsWith("/api/") ? route.fulfill({ status: 404, body: "" }) : route.continue()
  })
  await page.goto(path)
  await expect(page.locator("[data-list] [data-key^=acme]").first()).toBeAttached()
  // An open issue hides the board behind it.
  await expect(page.getByRole("button", { name: path === "/" ? "New issue" : "Log in to comment", exact: true })).toBeVisible()
  return sent
}
const prompt = (page: Page) => page.getByRole("dialog", { name: "Log in to change issues" })
const row = (page: Page, number: number) => page.locator(`[data-panel=updates] [data-key="${REPO}#${number}"]`)
async function asksForLogin(page: Page, what: string) {
  await expect(prompt(page), what).toBeVisible()
  await expect(prompt(page).getByRole("link", { name: "Log in with GitHub" }), what).toHaveAttribute("href", "/api/login")
  await page.keyboard.press("Escape")
  await expect(prompt(page), what).toHaveCount(0)
}

test("without a login every key that changes something asks for one", async ({ page, baseURL }) => {
  const sent = await open(page, baseURL!)
  await page.keyboard.press("g")
  await page.keyboard.press("u")
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.key ?? "")).toBe(`${REPO}#1`)
  for (const key of ["c", "e", "F2", "r", "a", "l", "p", "t", "s"]) {
    await row(page, 1).focus()
    await page.keyboard.press(key)
    await asksForLogin(page, `key ${key}`)
  }
  expect(sent).toEqual([])
})

test("without a login every button and menu that changes something asks for one", async ({ page, baseURL }) => {
  const sent = await open(page, baseURL!)
  await page.getByRole("button", { name: "New issue", exact: true }).click()
  await asksForLogin(page, "New issue")

  for (const name of ["Close as completed", "Close as not planned", "Close as duplicate", "Rename", "Labels", "Assign"]) {
    await row(page, 2).click({ button: "right" })
    await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click()
    await asksForLogin(page, `${name} in the menu of a row`)
  }

  await page.keyboard.press("ControlOrMeta+k")
  await page.getByRole("dialog", { name: "Commands" }).getByRole("option", { name: /^New issue/ }).click()
  await asksForLogin(page, "New issue in the command menu")

  await row(page, 1).focus()
  await page.keyboard.press("x")
  await row(page, 2).focus()
  await page.keyboard.press("x")
  for (const name of ["Labels", "Assign"]) {
    await page.getByRole("button", { name, exact: true }).click()
    await asksForLogin(page, `${name} of what is selected`)
  }
  expect(sent).toEqual([])
})

for (const width of [1440, 390])
  test(`an open issue without a login, ${width} wide`, async ({ page, baseURL }) => {
    const sent = await open(page, baseURL!, { path: `/${REPO}/1`, width })
    const panel = page.locator("[data-issue]")
    await expect(panel).toContainText("The text of it")
    for (const name of ["Close", "Labels", "Assign", "Edit title", "Edit text", "Log in to comment"]) {
      await panel.getByRole("button", { name, exact: true }).last().click()
      await asksForLogin(page, name)
      await expect(panel).toBeVisible()
    }
    await expect(panel.getByRole("textbox")).toHaveCount(0)
    expect(sent).toEqual([])

    // After the login somebody is back at the issue, and now it may ask what they can change.
    await panel.getByRole("button", { name: "Log in to comment" }).click()
    await prompt(page).getByRole("link", { name: "Log in with GitHub" }).click()
    await expect(page.getByRole("button", { name: "Account of friend", includeHidden: true }).first()).toBeAttached()
    await expect(panel).toContainText("The text of it")
    expect(new URL(page.url()).pathname).toBe(`/${REPO}/1`)
    expect(new URL(page.url()).hash).toBe("")
    await expect.poll(() => [...new Set(sent)]).toEqual(["POST /api/my/do"])
  })
