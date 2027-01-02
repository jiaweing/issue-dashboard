import { expect, type Locator, type Page, test } from "@playwright/test"

const at = new Date().toISOString()
const repos = Array.from({ length: 40 }, (_, i) => ({ name: `acme/repo-${String(i).padStart(2, "0")}`, url: "https://github.com/acme", isPrivate: false, open: 40 - i, updatedAt: at, opened: 1, closed: 1 }))
const issues = (state: "OPEN" | "CLOSED", from: number) =>
  Array.from({ length: 60 }, (_, i) => ({ repo: repos[i % 40].name, number: from + i, title: `Issue ${from + i}`, url: `https://github.com/acme/issues/${from + i}`, state, what: state === "OPEN" ? "opened" : "closed", createdAt: at, updatedAt: at, closedAt: state === "OPEN" ? null : at, by: "someone", labels: [], comments: 0 }))
const answer = { at, error: null, v: "1-public", state: { repos, updates: issues("OPEN", 100), closed: issues("CLOSED", 500) } }

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin !== new URL(baseURL!).origin) return route.abort()
    if (pathname === "/api/state") return route.fulfill({ json: { ...answer, at: new Date().toISOString() } })
    return pathname.startsWith("/api/") ? route.fulfill({ status: 404, body: "" }) : route.continue()
  })
})

type Place = { rows: Locator; scrolled: () => Promise<number>; picked: () => Promise<number> }

// Rows of the loading picture have other keys.
// Where rows can be picked by dragging, and how each place scrolls.
const numberIn = async (of: Locator) => ((await of.count()) ? Number.parseInt(await of.first().innerText()) : 0)
const pickedIssues = (page: Page) => () => numberIn(page.getByRole("status").filter({ hasText: "selected" }))
const places: Record<string, (page: Page) => Promise<Place>> = {
  "a panel": async (page) => {
    await page.setViewportSize({ width: 1440, height: 800 })
    await page.goto("/")
    const rows = page.locator("[data-panel=updates] [data-key^=acme]")
    return { rows, scrolled: () => boxOf(page).evaluate((el) => el.scrollTop), picked: pickedIssues(page) }
  },
  "the page on a tablet": async (page) => {
    await page.setViewportSize({ width: 900, height: 800 })
    await page.goto("/updates")
    return { rows: page.locator("[data-panel=updates] [data-key^=acme]"), scrolled: () => page.evaluate(() => scrollY), picked: pickedIssues(page) }
  },
  "a checkbox list": async (page) => {
    await page.setViewportSize({ width: 1440, height: 800 })
    await page.goto("/")
    await page.getByRole("button", { name: "Filter by repo" }).click()
    const list = page.locator("[cmdk-list]")
    return { rows: list.locator("[data-key]"), scrolled: () => list.evaluate((el) => el.scrollTop), picked: () => numberIn(list.getByText(/^\d+ selected$/)) }
  },
}
const boxOf = (page: Page) => page.locator("div.overflow-y-auto", { has: page.locator("[data-panel=updates]") }).last()
const frame = (page: Page) => page.locator("body > div.pointer-events-none.fixed.rounded-md")

async function onRow(page: Page, rows: Locator, n = 2) {
  await rows.first().waitFor()
  // A popover still moves while it opens.
  await page.waitForTimeout(400)
  const box = (await rows.nth(n).boundingBox())!
  const [x, y] = [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)]
  await page.mouse.move(x, y)
  return { x, y }
}
async function nothingPicked(page: Page, place: Place) {
  await page.waitForTimeout(100)
  await expect(frame(page)).toHaveCount(0)
  expect(await place.picked()).toBe(0)
}

for (const [name, open] of Object.entries(places))
  test.describe(name, () => {
    test("the wheel over the rows only scrolls", async ({ page }) => {
      const place = await open(page)
      const { x, y } = await onRow(page, place.rows)
      for (let i = 1; i <= 4; i++) {
        await page.mouse.wheel(0, 100)
        await page.mouse.move(x + i, y + i * 10)
      }
      await expect.poll(place.scrolled).toBeGreaterThan(100)
      await nothingPicked(page, place)
    })

    test("the wheel with the button down only scrolls", async ({ page }) => {
      const place = await open(page)
      const { x, y } = await onRow(page, place.rows)
      const address = page.url()
      await page.mouse.down()
      await page.mouse.wheel(0, 200)
      await expect.poll(place.scrolled).toBeGreaterThan(100)
      await page.mouse.move(x + 1, y)
      await nothingPicked(page, place)
      await page.mouse.move(x + 1, y + 60, { steps: 5 })
      await nothingPicked(page, place)
      await page.mouse.up()
      await nothingPicked(page, place)
      expect(page.url()).toBe(address)
    })

    test("a missed release picks nothing", async ({ page }) => {
      const place = await open(page)
      const { x, y } = await onRow(page, place.rows)
      const input = await page.context().newCDPSession(page)
      // As the browser tells it when the button was let go outside of the window.
      const move = (by: number) => input.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: y + by, button: "none", buttons: 0 })
      await page.mouse.down()
      await move(1)
      await page.mouse.wheel(0, 200)
      await expect.poll(place.scrolled).toBeGreaterThan(100)
      await move(2)
      await nothingPicked(page, place)
      await move(80)
      await nothingPicked(page, place)
    })

    test("dragging with the button held picks, and the wheel takes more along", async ({ page }) => {
      const place = await open(page)
      const { x, y } = await onRow(page, place.rows)
      await page.mouse.down()
      await page.mouse.move(x + 20, y + 120, { steps: 8 })
      await expect(frame(page)).toHaveCount(1)
      await expect.poll(place.picked).toBeGreaterThan(1)
      const before = await place.picked()
      await page.mouse.wheel(0, 200)
      await expect.poll(place.picked).toBeGreaterThan(before)
      const after = await place.picked()
      await page.mouse.up()
      await expect(frame(page)).toHaveCount(0)
      expect(await place.picked()).toBeGreaterThanOrEqual(after)
    })
  })

test("pulling the scrollbar only scrolls", async ({ page }) => {
  const place = await places["a panel"](page)
  await onRow(page, place.rows)
  const box = (await boxOf(page).boundingBox())!
  expect(await boxOf(page).evaluate((el: HTMLElement) => el.offsetWidth - el.clientWidth)).toBeGreaterThan(0)
  const x = box.x + box.width - 4
  await page.mouse.move(x, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(x - 30, box.y + 200, { steps: 10 })
  await expect.poll(place.scrolled).toBeGreaterThan(100)
  await nothingPicked(page, place)
  await page.mouse.up()
  await nothingPicked(page, place)
})

for (const name of ["a panel", "a checkbox list"])
  test(`a scrollbar that lies over the rows of ${name} picks nothing`, async ({ page }) => {
    const place = await places[name](page)
    await onRow(page, place.rows)
    await page.addStyleTag({ content: "::-webkit-scrollbar { display: none !important }" })
    const box = (await (name === "a panel" ? boxOf(page) : page.locator("[cmdk-list]")).boundingBox())!
    const x = box.x + box.width - 7
    const { y } = (await place.rows.nth(1).boundingBox())!
    await page.mouse.move(x, y + 10)
    await page.mouse.down()
    await page.mouse.move(x, y + 150, { steps: 10 })
    await nothingPicked(page, place)
  })

test("a click still opens the issue", async ({ page }) => {
  const { rows } = await places["a panel"](page)
  await onRow(page, rows)
  await page.mouse.down()
  await page.mouse.up()
  await expect(page).toHaveURL(/\/acme\/repo-\d+\/\d+$/)
})
