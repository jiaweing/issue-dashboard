import { expect, type Locator, type Page, test } from "@playwright/test"

const at = new Date().toISOString()
const NAMES = ["acme/one", "acme/two", "acme/three", "acme/four", "acme/five"]
const PANELS = ["repos", "updates", "closed"]
const FIVE = ["updates", "closed", "repo:acme/one", "repo:acme/two", "repo:acme/three"]
const repos = NAMES.map((name, i) => ({ name, url: `https://github.com/${name}`, isPrivate: false, open: 50 - i * 10, updatedAt: at, opened: 1, closed: 1 }))
const issues = (state: "OPEN" | "CLOSED", from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ repo: NAMES[i % 5], number: from + i, title: `Issue ${from + i}`, url: `https://github.com/${NAMES[i % 5]}/issues/${from + i}`, state, what: state === "OPEN" ? "opened" : "closed", createdAt: at, updatedAt: at, closedAt: state === "OPEN" ? null : at, by: "someone", labels: [{ name: "bug", color: "0e8a16" }], comments: 2 }))

type Setup = { path?: string; width?: number; rows?: number; saved?: Record<string, unknown> }

// Everything is made up, and nothing reaches GitHub.
async function open(page: Page, baseURL: string, { path = "/", width = 1440, rows = 200, saved = {} }: Setup = {}) {
  await page.setViewportSize({ width, height: 800 })
  await page.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin !== new URL(baseURL).origin) return route.abort()
    if (pathname === "/api/state") return route.fulfill({ json: { at: new Date().toISOString(), error: null, v: "1-public", state: { repos, updates: issues("OPEN", 1000, rows), closed: issues("CLOSED", 5000, rows) } } })
    return pathname.startsWith("/api/") ? route.fulfill({ status: 404, body: "" }) : route.continue()
  })
  // Only once, so that a reload finds what the page saved.
  await page.addInitScript((saved) => {
    if (sessionStorage.getItem("ready")) return
    sessionStorage.setItem("ready", "1")
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, JSON.stringify(value))
  }, saved)
  await page.goto(path)
  await page.locator("[data-key^='acme/']").first().waitFor()
  await settled(page)
}

// The made-up panels of the skeleton are still there while they fade out.
const settled = (page: Page) => expect(page.locator("[skullet-loading], [skullet-ghost]")).toHaveCount(0)
const item = (page: Page, key: string) => page.locator(`[data-sort-key="${key}"]`)
const head = (page: Page, panel: string) => item(page, panel).locator("h2")
const lifted = (page: Page) => page.locator("[data-dragging=lift]")
const sorting = (page: Page) => page.locator("[data-sorting]")
const order = (page: Page) => page.locator("[data-group] > [data-sort-key]").evaluateAll((all) => all.map((el) => el.getAttribute("data-sort-key")))
const savedOrder = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("issues-panels")!).panels)
const boxOf = async (of: Locator) => (await of.boundingBox())!
const middle = async (of: Locator) => {
  const { x, y, width, height } = await boxOf(of)
  return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
}
const widthOf = async (of: Locator) => (await boxOf(of)).width
const near = (found: number, wanted: number, by = 3) => expect(Math.abs(found - wanted)).toBeLessThanOrEqual(by)
const body = (page: Page, panel: string) => item(page, panel).locator("div.overflow-y-auto").first()

async function press(page: Page, of: Locator) {
  const from = await middle(of)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  return from
}

test("a panel follows the pointer and the others make room", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  const before = await boxOf(item(page, "repos"))
  const other = await boxOf(item(page, "updates"))
  const last = await boxOf(item(page, "closed"))
  const from = await press(page, head(page, "repos"))
  await page.mouse.move(from.x + 900, from.y + 40, { steps: 15 })

  await expect(lifted(page)).toHaveCount(1)
  // The panel itself is under the pointer, with its real rows.
  await expect(lifted(page).locator("[data-key='acme/one']")).toBeVisible()
  await page.waitForTimeout(300)
  near((await boxOf(lifted(page))).x, before.x + 900, 20)
  // The first one takes the place at the left, and a space as wide as the panel opens at the right.
  near((await boxOf(item(page, "updates"))).x, before.x)
  near((await boxOf(item(page, "closed"))).x, last.x + last.width - before.width - last.width - (last.x - other.x - other.width))
  expect(await savedOrder(page)).toEqual(PANELS)

  await page.mouse.up()
  await expect.poll(() => order(page)).toEqual(["updates", "closed", "repos"])
  await expect(sorting(page)).toHaveCount(0)
  expect(await savedOrder(page)).toEqual(["updates", "closed", "repos"])
  // Each keeps its width, and nothing of the drag stays behind.
  near(await widthOf(item(page, "repos")), before.width)
  near(await widthOf(item(page, "updates")), other.width)
  near((await boxOf(item(page, "repos"))).x + before.width, last.x + last.width)
  expect(await item(page, "repos").locator("section").evaluate((el) => [el.style.position, el.style.translate, el.style.scale, el.style.zIndex])).toEqual(["", "", "", ""])
  // The press was on the name, but it was a drag.
  await expect(page.locator("[data-edit]")).toHaveCount(0)
})

test("Escape puts everything back", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  const before = await boxOf(item(page, "closed"))
  const from = await press(page, head(page, "closed"))
  await page.mouse.move(from.x - 900, from.y, { steps: 10 })
  await expect(lifted(page)).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(sorting(page)).toHaveCount(0)
  await page.mouse.move(from.x - 700, from.y, { steps: 3 })
  await expect(lifted(page)).toHaveCount(0)
  await page.mouse.up()
  expect(await order(page)).toEqual(PANELS)
  near((await boxOf(item(page, "closed"))).x, before.x)
  await expect(page.locator("[data-edit]")).toHaveCount(0)
  // The next click is a click again.
  await head(page, "closed").locator("[data-editable]").click()
  await expect(page.locator("[data-edit]")).toHaveCount(1)
})

test("Ctrl and the arrows move a panel, and nothing else changes", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  const scrolled = () => body(page, "updates").evaluate((el) => el.scrollTop)
  await body(page, "updates").evaluate((el) => el.scrollTo(0, 300))
  await expect.poll(scrolled).toBe(300)
  const width = await widthOf(item(page, "updates"))
  const options = page.getByRole("button", { name: "Options of Latest updates" })
  await options.focus()

  await page.keyboard.press("Control+ArrowRight")
  expect(await order(page)).toEqual(["repos", "closed", "updates"])
  await expect(page.getByText("Latest updates, place 3 of 3")).toBeAttached()
  await expect(options).toBeFocused()
  expect(await scrolled()).toBe(300)
  // There is nothing further to the right.
  await page.keyboard.press("Control+ArrowRight")
  expect(await order(page)).toEqual(["repos", "closed", "updates"])
  await page.keyboard.press("Control+ArrowLeft")
  await page.keyboard.press("Control+ArrowLeft")
  expect(await order(page)).toEqual(["updates", "repos", "closed"])
  await expect(page.getByText("Latest updates, place 1 of 3")).toBeAttached()
  await expect(options).toBeFocused()
  expect(await scrolled()).toBe(300)
  await expect.poll(async () => Math.round(Math.abs((await widthOf(item(page, "updates"))) - width))).toBeLessThanOrEqual(3)
})

test("the edges still resize, and a width goes along with its panel", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await item(page, "updates").getByRole("button", { name: "Options of Latest updates" }).focus()
  // The group has seen both orders with the first widths.
  await page.keyboard.press("Control+ArrowRight")
  await page.keyboard.press("Control+ArrowLeft")
  const before = await widthOf(item(page, "repos"))
  const from = await press(page, page.locator("[data-slot=resizable-handle]").first())
  await page.mouse.move(from.x + 120, from.y, { steps: 6 })
  await page.mouse.up()
  const wide = await widthOf(item(page, "repos"))
  near(wide, before + 120, 12)
  expect(await order(page)).toEqual(PANELS)

  for (const key of ["ArrowRight", "ArrowLeft"]) {
    await item(page, "updates").getByRole("button", { name: "Options of Latest updates" }).focus()
    await page.keyboard.press(`Control+${key}`)
    await page.waitForTimeout(300)
    near(await widthOf(item(page, "repos")), wide)
  }
})

test("the menu moves a panel, and a press in it lifts nothing", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await page.getByRole("button", { name: "Options of Repos" }).click()
  const right = page.getByRole("menuitem", { name: "Move right" })
  await page.waitForTimeout(300)
  const from = await press(page, right)
  await page.mouse.move(from.x + 8, from.y + 2, { steps: 4 })
  await expect(sorting(page)).toHaveCount(0)
  await page.mouse.up()
  await expect.poll(() => order(page)).toEqual(["updates", "repos", "closed"])
  await expect(page.getByText("Repos, place 2 of 3")).toBeAttached()
  await page.getByRole("button", { name: "Options of Repos" }).click()
  await page.getByRole("menuitem", { name: "Close" }).click()
  await expect.poll(() => order(page)).toEqual(["updates", "closed"])
})

test("a click renames a panel", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  const name = head(page, "updates").locator("[data-editable]")
  const rename = async (to: string) => {
    await name.click()
    await expect(page.locator("[data-edit]")).toHaveCount(1)
    await page.keyboard.type(to)
    await page.keyboard.press("Enter")
    await expect(name).toHaveText(to)
  }
  await rename("Inbox")
  await expect(page.getByRole("status").filter({ hasText: "Panel renamed" })).toBeVisible()
  await page.getByRole("button", { name: "Undo" }).first().click()
  await expect(name).toHaveText("Latest updates")
  await rename("Inbox")
  await expect(page.getByRole("region", { name: "Inbox" })).toBeVisible()
  await page.reload()
  await page.locator("[data-key='acme/one']").first().waitFor()
  await settled(page)
  await expect(name).toHaveText("Inbox")
  // While it is edited, a drag marks text.
  await name.click()
  const from = await press(page, name)
  await page.mouse.move(from.x + 30, from.y, { steps: 4 })
  await expect(sorting(page)).toHaveCount(0)
  await page.mouse.up()
})

test("the board scrolls near its edge", async ({ page, baseURL }) => {
  await open(page, baseURL!, { width: 1060, saved: { "issues-panels": { panels: FIVE, sizes: {} } } })
  const scrolled = () => page.locator("[data-group]").evaluate((el) => el.parentElement!.scrollLeft)
  const from = await press(page, head(page, "updates"))
  await page.mouse.move(1050, from.y, { steps: 10 })
  await expect.poll(scrolled).toBeGreaterThan(150)
  await page.mouse.up()
  await expect.poll(() => order(page)).toEqual([...FIVE.slice(1), "updates"])
})

test("nothing glides when the system asks for less motion", async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await open(page, baseURL!)
  const from = await press(page, head(page, "repos"))
  await page.mouse.move(from.x + 900, from.y, { steps: 10 })
  await expect(lifted(page)).toHaveCount(1)
  expect(await page.locator("[data-group] > [data-sort-key]").evaluateAll((all) => all.flatMap((el) => [el, el.firstElementChild!, el.querySelector("section")!]).flatMap((el) => el.getAnimations()).length)).toBe(0)
  await page.mouse.up()
  expect(await order(page)).toEqual(["updates", "closed", "repos"])
  await expect(sorting(page)).toHaveCount(0)
})

test("five panels of 100 cards stay smooth", async ({ page, baseURL }) => {
  test.setTimeout(60_000)
  await open(page, baseURL!, { rows: 600, saved: { "issues-panels": { panels: FIVE, sizes: {} }, "issues-view": { layout: "cards" } } })
  await page.getByRole("button", { name: "Show more" }).first().click()
  for (const panel of FIVE) expect(await item(page, panel).locator("[data-key]").count()).toBeGreaterThanOrEqual(100)
  await page.waitForTimeout(1000)

  await page.evaluate(() => {
    const seen = { tasks: [] as number[], gaps: [] as number[], changes: 0, on: true }
    Object.assign(window, { seen })
    new PerformanceObserver((list) => seen.on && seen.tasks.push(...list.getEntries().map((e) => Math.round(e.duration)))).observe({ type: "longtask" })
    new MutationObserver((all) => seen.on && (seen.changes += all.length)).observe(document.querySelector("[data-group]")!, { childList: true, characterData: true, subtree: true })
    let last = performance.now()
    const step = (now: number) => {
      seen.gaps.push(now - last)
      last = now
      if (seen.on) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
  const from = await press(page, head(page, FIVE[0]))
  await page.mouse.move(from.x + 1100, from.y + 30, { steps: 60 })
  await page.mouse.move(from.x, from.y + 60, { steps: 60 })
  await page.mouse.move(from.x + 600, from.y, { steps: 60 })
  await expect(lifted(page)).toHaveCount(1)
  const { tasks, gaps, changes } = await page.evaluate(() => {
    const { seen } = window as unknown as { seen: { tasks: number[]; gaps: number[]; changes: number; on: boolean } }
    seen.on = false
    return seen
  })
  await page.mouse.up()
  await expect.poll(() => order(page)).not.toEqual(FIVE)
  const sorted = [...gaps].sort((a, b) => a - b)
  const typical = sorted[Math.floor(sorted.length / 2)]
  console.log(`frames: ${gaps.length}, typical ${typical.toFixed(1)} ms, longest ${sorted.at(-1)!.toFixed(1)} ms, tasks over 50 ms: ${tasks.join(", ") || "none"}`)
  // React draws nothing on the way. A machine without a graphics card and with other tests beside it is slow at times.
  expect(changes).toBe(0)
  expect(typical).toBeLessThan(50)
  expect(Math.max(0, ...tasks)).toBeLessThan(150)
})

const BOARDS = { "issues-boards": ["one", "two", "three"] }
const boards = (page: Page) => page.locator("[data-board]").evaluateAll((all) => all.map((el) => el.getAttribute("data-board")))
const savedBoards = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("issues-boards")!))

test("saved boards get an order of their own", async ({ page, baseURL }) => {
  await open(page, baseURL!, { saved: BOARDS })
  const show = async () => {
    await page.getByRole("button", { name: "Settings" }).click()
    await page.getByRole("button", { name: "Accounts" }).click()
    await page.locator("[data-board]").first().waitFor()
    await page.waitForTimeout(300)
  }
  await show()
  const address = page.url()
  const to = await middle(page.locator("[data-board=one] a"))
  const from = await press(page, page.locator("[data-board=three] a"))
  await page.mouse.move(from.x, to.y - 10, { steps: 10 })
  await expect(lifted(page)).toHaveCount(1)
  await page.mouse.up()
  await expect.poll(() => boards(page)).toEqual(["three", "one", "two"])
  expect(await savedBoards(page)).toEqual(["three", "one", "two"])
  expect(page.url()).toBe(address)

  const row = page.locator("[data-board=three] a")
  await row.focus()
  await page.keyboard.press("Control+ArrowDown")
  expect(await boards(page)).toEqual(["one", "three", "two"])
  await expect(row).toBeFocused()
  await expect(page.getByText("three, place 2 of 3")).toBeAttached()
  await page.reload()
  await show()
  expect(await boards(page)).toEqual(["one", "three", "two"])
})

const rows = (page: Page) => page.locator("[data-list=repos] [data-key]").evaluateAll((all) => all.map((el) => el.getAttribute("data-key")!.slice(5)))
const grip = (page: Page, repo: string) => item(page, repo).locator("[data-sort-handle=grip]")

test("repos get an order of their own", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await page.getByRole("button", { name: "Sort and filter Repos" }).click()
  await page.getByRole("combobox", { name: "Sort" }).click()
  await page.getByRole("option", { name: "My order" }).click()
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("combobox", { name: "Sort" })).toHaveCount(0)
  await expect(grip(page, "acme/one")).toBeVisible()
  // It begins with the order that was there.
  expect(await rows(page)).toEqual(["one", "two", "three", "four", "five"])

  const to = await middle(item(page, "acme/three"))
  const from = await press(page, grip(page, "acme/one"))
  await page.mouse.move(from.x, to.y + 10, { steps: 10 })
  await expect(lifted(page)).toHaveCount(1)
  await page.mouse.up()
  await expect.poll(() => rows(page)).toEqual(["two", "three", "one", "four", "five"])
  // No repo was picked and the panel stayed where it is.
  await expect(page.locator("[data-list=repos] [aria-pressed=true]")).toHaveCount(0)
  expect(await order(page)).toEqual(PANELS)

  const row = page.locator("[data-list=repos] [data-key='acme/five']")
  await row.focus()
  await page.keyboard.press("Control+ArrowUp")
  expect(await rows(page)).toEqual(["two", "three", "one", "five", "four"])
  await expect(row).toBeFocused()
  // Without Ctrl they only go from row to row.
  await page.keyboard.press("ArrowDown")
  await expect(page.locator("[data-list=repos] [data-key='acme/four']")).toBeFocused()
  await page.reload()
  await page.locator("[data-key='acme/one']").first().waitFor()
  await settled(page)
  await expect(grip(page, "acme/one")).toBeVisible()
  expect(await rows(page)).toEqual(["two", "three", "one", "five", "four"])
})

test.describe("with a finger", () => {
  test.use({ hasTouch: true, isMobile: true })

  async function finger(page: Page) {
    const input = await page.context().newCDPSession(page)
    const send = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => input.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] })
    return {
      down: (x: number, y: number) => send("touchStart", x, y),
      up: () => send("touchEnd"),
      async slide(from: { x: number; y: number }, to: { x: number; y: number }, steps = 10) {
        for (let i = 1; i <= steps; i++) {
          await send("touchMove", from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps)
          await page.waitForTimeout(16)
        }
      },
    }
  }

  test("holding the head lifts a panel, a tap does not", async ({ page, baseURL }) => {
    await open(page, baseURL!, { width: 1280 })
    const touch = await finger(page)
    const from = await middle(head(page, "repos"))
    // Moving at once is no hold.
    await touch.down(from.x, from.y)
    await touch.slide(from, { x: from.x + 200, y: from.y })
    await expect(sorting(page)).toHaveCount(0)
    await touch.up()
    expect(await order(page)).toEqual(PANELS)

    await touch.down(from.x, from.y)
    await expect(lifted(page)).toHaveCount(1)
    await touch.slide(from, { x: from.x + 850, y: from.y })
    await touch.up()
    await expect.poll(() => order(page)).toEqual(["updates", "closed", "repos"])
    await expect(page.locator("[data-edit]")).toHaveCount(0)
  })

  test("repos move by their grip, and the swipe and the menu stay", async ({ page, baseURL }) => {
    await open(page, baseURL!, { width: 390, saved: { "issues-panel-views": { repos: { repoSort: "own", order: NAMES } } } })
    const touch = await finger(page)
    const from = await middle(grip(page, "acme/one"))
    const to = await middle(item(page, "acme/three"))
    await touch.down(from.x, from.y)
    await touch.slide(from, { x: from.x - 60, y: to.y + 10 })
    await expect(lifted(page)).toHaveCount(1)
    await touch.up()
    await expect.poll(() => rows(page)).toEqual(["two", "three", "one", "four", "five"])
    expect(new URL(page.url()).pathname).toBe("/")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    const row = await middle(page.locator("[data-list=repos] [data-key='acme/two']"))
    await touch.down(row.x, row.y)
    await expect(page.getByRole("dialog")).toBeVisible()
    await touch.up()
    await expect(sorting(page)).toHaveCount(0)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    await touch.down(300, row.y)
    await touch.slide({ x: 300, y: row.y }, { x: 60, y: row.y })
    await touch.up()
    await expect(page).toHaveURL(/\/updates$/)
  })

  test("holding a saved board lifts it, and the drawer stays", async ({ page, baseURL }) => {
    await open(page, baseURL!, { width: 390, saved: BOARDS })
    await page.getByRole("button", { name: "Settings" }).tap()
    await page.getByRole("button", { name: "Accounts" }).tap()
    await page.getByRole("button", { name: "Make taller" }).tap()
    await page.waitForTimeout(900)
    const address = page.url()
    const drawer = page.getByRole("dialog")
    const top = (await boxOf(drawer)).y
    const touch = await finger(page)
    const from = await middle(page.locator("[data-board=one] a"))
    const to = await middle(page.locator("[data-board=three] a"))
    await touch.down(from.x, from.y)
    await expect(lifted(page)).toHaveCount(1)
    await touch.slide(from, { x: from.x, y: to.y + 10 })
    await touch.up()
    await expect.poll(() => boards(page)).toEqual(["two", "three", "one"])
    await page.waitForTimeout(600)
    near((await boxOf(drawer)).y, top)
    expect(page.url()).toBe(address)
  })
})
