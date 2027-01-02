import { expect, type Page, test } from "@playwright/test"
import { headline, inRepos, rows } from "./numbers"

// The site as it is, with its real issues and without a login. The number at the top is counted again in the list.
test.skip(!process.env.BASE_URL, "needs the live site")

const FILTERS: { name: string; view?: object; rules?: string[] }[] = [
  { name: "repo", view: { repos: ["renowntf/renown"] } },
  { name: "search", view: { q: "phone" } },
  { name: "today", view: { today: true } },
  { name: "opened", view: { kind: "opened" } },
  { name: "open", view: { kind: "OPEN" } },
  { name: "closed", view: { kind: "closed" } },
  { name: "label", rules: ["label:priority:high"] },
  { name: "label left out", rules: ["-label:type:feature"] },
  { name: "opened by", rules: ["author:jiaweing"] },
  { name: "assigned to", rules: ["assignee:jiaweing"] },
  { name: "state", rules: ["state:open"] },
  { name: "several", view: { repos: ["titantf/titan"] }, rules: ["label:type:bug", "label:priority:high"] },
]

async function open(page: Page, path: string, width: number, { view, rules = [] }: { view?: object; rules?: string[] }) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
  await page.addInitScript(
    ([view, rules]) => {
      localStorage.setItem("plausible_ignore", "true")
      if (sessionStorage.getItem("ready")) return
      sessionStorage.setItem("ready", "1")
      if (view) localStorage.setItem("issues-view", JSON.stringify(view))
      localStorage.setItem("issues-rules", JSON.stringify({ "": { rules } }))
    },
    [view, rules.map((text, i) => ({ id: `rule-${i}`, text, in: ["board"] }))] as const,
  )
  await page.goto(path)
}

for (const width of [1440, 390]) {
  const isPhone = width === 390
  for (const { name, ...setup } of FILTERS)
    test(`the live number at the top is what the list has at ${width}: ${name}`, async ({ page }, info) => {
      test.setTimeout(90_000)
      await open(page, isPhone ? "/updates" : "/", width, setup)
      await expect(headline(page)).toHaveText(name === "closed" ? /^\d+ latest closes$/ : /^\d+ of \d+ open$/, { timeout: 30_000 })
      await page.screenshot({ path: info.outputPath("page.png") })
      // With the closed ones in between a list can hold thousands.
      await page.evaluate(async () => {
        const more = () => document.querySelector<HTMLElement>('[data-panel="updates"] ~ [data-more]')
        for (let i = 0; i < 100 && more(); i++) {
          more()!.click()
          await new Promise((done) => setTimeout(done, 50))
        }
      })
      // The board goes on while this counts.
      await expect(async () => {
        const text = (await headline(page).textContent())!
        const top = Number.parseInt(text)
        const list = (await rows(page, "updates", name === "closed" ? "Closed" : "Open")).length
        const repos = isPhone ? top : await inRepos(page)
        console.log(`${width} ${name}: "${text}", title "${await page.title()}", list ${list}${isPhone ? "" : `, repos ${repos}`}`)
        expect({ list, repos }).toEqual({ list: top, repos: top })
        expect(await page.title()).toBe(name === "closed" ? text : `${text} issues`)
      }).toPass({ timeout: 15_000 })
    })

  test(`the live statistics have the same number at ${width}`, async ({ page }, info) => {
    await open(page, "/stats", width, { rules: ["label:priority:high"] })
    await expect(headline(page)).toHaveText(/^\d+ of \d+ open$/)
    const top = Number.parseInt((await headline(page).textContent())!)
    const now = page.getByText("Open now", { exact: true }).locator("xpath=following-sibling::p[1]")
    // The skeleton has one too.
    await expect(now).toHaveCount(1)
    await expect(now).toHaveText(String(top))
    await page.screenshot({ path: info.outputPath("page.png") })
    await page.getByRole("button", { name: "Clear the filters" }).click()
    await expect(headline(page)).toHaveText(/^\d+ open$/)
  })
}
