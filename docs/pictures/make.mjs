// Makes the banner, the share pictures and the screenshots of the README from the live site.
// Run it with the workflow "pictures" on GitHub, which has the fonts of Windows and Chrome.
//   node docs/pictures/make.mjs <folder>
// NAME is the name in the banner. Only what a visitor without a login sees is used, so only public repos.
import { mkdirSync } from "node:fs"
import { chromium } from "@playwright/test"

const NAME = process.env.NAME || "Issue dashboard"
const LINE = process.env.LINE || "A live board of GitHub issues for any account"
const SITE = process.env.SITE || "https://issues.jiaweing.com"
const out = process.argv[2] ?? "pictures"
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ channel: "chrome" })

/** Opens the live site as a visitor. With `late`, those rows arrive with the second look, so the page lights them up by itself. */
async function open({ path = "/", width, height, scale = 2, theme, tint = "purple", storage = {}, late }) {
  const phone = width < 600
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: phone, isMobile: phone, serviceWorkers: "block", reducedMotion: "reduce", colorScheme: theme === "light" ? "light" : "dark" })
  await context.addInitScript((all) => Object.entries(all).forEach(([key, value]) => localStorage.setItem(key, JSON.stringify(value))), { "issues-settings": { theme, tint, stay: "0", speed: "10" }, ...storage })
  const page = await context.newPage()
  let looks = 0
  await page.route("**/api/state*", async (route) => {
    const response = await route.fetch()
    const answer = await response.json()
    if (!answer.state) return route.fulfill({ response })
    if (answer.state.repos.some((repo) => repo.isPrivate)) throw new Error("A private repo on the public board")
    if (late && !looks++) {
      const { repos, updates, closed } = answer.state
      const without = (list, rows) => list.filter((_, i) => !rows.includes(i))
      const picked = late(answer.state)
      answer.v = "before"
      answer.state = { ...answer.state, repos: without(repos, picked.repos ?? []), updates: without(updates, picked.updates ?? []), closed: without(closed, picked.closed ?? []) }
    }
    return route.fulfill({ response, json: answer })
  })
  await page.goto(SITE + path, { waitUntil: "load" })
  // The loading picture has neither.
  await page.locator(path === "/stats" ? "section[aria-label] svg" : path.length > 12 ? "section[aria-label=Comments]" : "[data-key*='/']").first().waitFor({ timeout: 30_000 })
  if (late) {
    await page.waitForTimeout(1_000)
    const second = page.waitForResponse((r) => r.url().includes("/api/state?v=before"))
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
    await second
    await page.locator(".fresh").first().waitFor({ timeout: 10_000 })
  }
  await settle(page)
  return page
}
async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].filter((i) => !i.complete && i.getBoundingClientRect().top < innerHeight).map((i) => new Promise((done) => ((i.onload = done), (i.onerror = done), setTimeout(done, 5_000)))))
  })
  await page.waitForTimeout(800)
}

/** Where the picked repos are in the lists, so that the rows that light up are the ones on screen. */
const rowsOf = (list, repos, wanted) => {
  const shown = list.map((issue, i) => [issue, i]).filter(([issue]) => !repos || repos.includes(issue.repo))
  return wanted.map((n) => shown[n]?.[1]).filter((i) => i !== undefined)
}

// ---- The banner ----

const SHOWN = ["jiaweing/ground", "jiaweing/mobilecn", "jiaweing/issue-dashboard", "jiaweing/megacharged", "Alchemy-OSS/alchemy"]
const PANELS = ["repos", "updates", "closed", "repo:jiaweing/ground"]

async function panels(theme) {
  const shot = {}
  await Promise.all(
    [
      ["repos", "green", { repos: [1, 4] }],
      ["updates", "amber", { updates: [0] }],
      ["closed", "purple", { closed: [1] }],
    ].map(async ([panel, tint, rows]) => {
      const page = await open({
        width: 1280,
        height: 1000,
        scale: 3,
        theme,
        tint,
        storage: {
          "issues-view": { layout: "cards", comments: false },
          "issues-panels": { panels: PANELS, sizes: Object.fromEntries(PANELS.map((p) => [p, 25])) },
          "issues-panel-views": { updates: { repos: SHOWN }, closed: { repos: SHOWN } },
        },
        late: ({ updates, closed }) => ({ repos: rows.repos, updates: rowsOf(updates, SHOWN, rows.updates ?? []), closed: rowsOf(closed, SHOWN, rows.closed ?? []) }),
      })
      const section = page.locator(`section:has([data-panel="${panel}"])`)
      const box = await section.boundingBox()
      console.log(theme, panel, JSON.stringify(box), "lit", await section.locator(".fresh").count())
      shot[panel] = `data:image/png;base64,${(await section.screenshot()).toString("base64")}`
      await page.context().close()
    }),
  )
  return shot
}

const LOOKS = {
  light: { field: "#56cf6c", rings: ["#8fe69d", "#7cdf8c", "#69d77c"], mark: "#0c2113", ink: "#0c2113", line: "#12401f", shade: "0 6px 22px rgb(8 60 24 / .16)" },
  dark: { field: "#0b0e0c", rings: ["#1c5a2a", "#153f1f", "#102817"], mark: "#3fb950", ink: "#f4f7f4", line: "#9db3a2", shade: "0 6px 24px rgb(0 0 0 / .4)" },
}

const escaped = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

function banner(look, shot, height) {
  // The mark of the app is an open issue: a ring and a dot. Its waves are an update that arrives.
  const [x, y] = [704, 146]
  const waves = look.rings.map((color, i) => [color, 190 + i * 136]).reverse()
  const panel = (name, left, top) => `<img class="panel" src="${shot[name]}" style="left:${left}px;top:${top}px">`
  return `<!doctype html><meta charset="utf-8"><style>
    * { margin: 0; box-sizing: border-box }
    body { width: 1280px; height: ${height}px; overflow: hidden; position: relative; background: ${look.field}; font-family: system-ui, "Segoe UI", sans-serif; color: ${look.ink} }
    svg, h1, p, .panel { position: absolute }
    h1 { left: 56px; top: 40px; width: 560px; font-weight: 900; line-height: .92; letter-spacing: -.03em; transform-origin: 0 0 }
    h1 span { display: block; width: max-content }
    p { left: 62px; width: 440px; font-size: 27px; line-height: 1.22; font-weight: 600; letter-spacing: -.015em; color: ${look.line}; text-wrap: balance }
    .panel { width: 376px; border-radius: 18px; box-shadow: ${look.shade} }
  </style>
  <svg width="1280" height="${height}">
    ${waves.map(([color, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`).join("")}
    <circle cx="${x}" cy="${y}" r="82" fill="none" stroke="${look.mark}" stroke-width="31"/>
    <circle cx="${x}" cy="${y}" r="26" fill="${look.mark}"/>
  </svg>
  <h1>${NAME.split(" ").map((word) => `<span>${escaped(word)}</span>`).join("")}</h1>
  <p>${escaped(LINE)}</p>
  ${panel("repos", 56, 418)}${panel("updates", 452, 296)}${panel("closed", 848, 56)}
  <script>
    // Any name fits: the widest word fills the column, as long as two lines leave room for the text below.
    const h1 = document.querySelector("h1")
    const widest = () => Math.max(...[...h1.children].map((line) => line.getBoundingClientRect().width))
    h1.style.fontSize = "100px"
    h1.style.fontSize = Math.min(100 * 500 / widest(), 236 / (h1.children.length * .92)) + "px"
    document.querySelector("p").style.top = h1.getBoundingClientRect().bottom + 26 + "px"
  </script>`
}

async function banners(theme) {
  const shot = await panels(theme)
  const draw = async (file, width, height, scale) => {
    const page = await browser.newPage({ viewport: { width: 1280, height }, deviceScaleFactor: (width / 1280) * scale })
    await page.setContent(banner(LOOKS[theme], shot, height), { waitUntil: "load" })
    await settle(page)
    await page.screenshot({ path: `${out}/${file}.png` })
    await page.close()
  }
  await Promise.all([
    draw(`banner-${theme}`, 1280, 640, 2),
    theme === "light" && draw("social", 1280, 640, 1),
    // The size that other sites ask of a page.
    theme === "light" && draw("share", 1200, 672, 1),
  ])
}

// ---- The screenshots ----

const ISSUE = process.env.ISSUE || "/jiaweing/ground/7"
const calm = { "issues-panel-views": { updates: { repos: SHOWN }, closed: { repos: SHOWN } } }
const late = ({ updates, closed }) => ({ repos: [1, 6], updates: rowsOf(updates, SHOWN, [0, 2]), closed: rowsOf(closed, SHOWN, [1]) })

async function screens(theme) {
  const wide = { width: 1440, height: 900, scale: 1.5, theme }
  const phone = { width: 390, height: 844, scale: 2, theme }
  const shots = {
    desktop: { ...wide, storage: calm, late },
    issue: { ...wide, storage: calm, path: ISSUE },
    stats: { ...wide, path: "/stats" },
    "phone-list": { ...phone, path: "/updates", storage: calm, late },
    "phone-issue": { ...phone, storage: calm, path: ISSUE },
    "phone-stats": { ...phone, path: "/stats" },
  }
  await Promise.all(
    Object.entries(shots).map(async ([name, how]) => {
      try {
        const page = await open(how)
        if (name.includes("issue") || name.includes("stats")) await page.waitForTimeout(4_000)
        await page.screenshot({ path: `${out}/${name}-${theme}.png` })
        await page.context().close()
      } catch (e) {
        console.log("FAILED", name, theme, e.message)
        process.exitCode = 1
      }
    }),
  )
}

const only = process.env.ONLY
const looks = ["light", "dark"]
for (const theme of looks) await Promise.all([only !== "screens" && banners(theme), only !== "banner" && screens(theme)])
await browser.close()
