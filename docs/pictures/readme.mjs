// Pictures of a README as GitHub shows it, to check it in light, dark and on a phone.
//   node docs/pictures/readme.mjs <folder> <owner/repo> ...
import { mkdirSync } from "node:fs"
import { chromium } from "@playwright/test"

const [out, ...repos] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: "chrome" })
const looks = ["light", "dark"].flatMap((theme) => [[theme, "desktop", 1440, 900], [theme, "phone", 390, 844]])

for (const repo of repos)
  await Promise.all(
    looks.map(async ([theme, size, width, height]) => {
      const phone = size === "phone"
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone, colorScheme: theme })
      const name = `${repo.split("/")[1]}-${size}-${theme}`
      try {
        await page.goto(`https://github.com/${repo}`, { waitUntil: "load" })
        const readme = page.locator("article.markdown-body").first()
        await readme.waitFor({ timeout: 30_000 })
        // Pictures further down load when they come near.
        const left = await readme.evaluate(async (article) => {
          const pictures = [...article.querySelectorAll("img")]
          for (const picture of pictures) picture.loading = "eager"
          await Promise.all(pictures.map((p) => p.decode().catch(() => {})))
          return { broken: pictures.filter((p) => !p.naturalWidth).map((p) => p.src), wide: [...article.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest("pre, table, markdown-accessiblity-table")).length }
        })
        console.log(name, JSON.stringify(left))
        if (left.broken.length) process.exitCode = 1
        await page.screenshot({ path: `${out}/${name}-top.png` })
        await readme.screenshot({ path: `${out}/${name}.png` })
      } catch (e) {
        console.log("FAILED", name, e.message)
        process.exitCode = 1
      }
      await page.close()
    }),
  )
await browser.close()