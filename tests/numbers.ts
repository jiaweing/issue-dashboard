import type { Page } from "@playwright/test"

export const headline = (page: Page) => page.getByRole("heading", { level: 1 })
// The numbers of the rows that are open, or closed. The skeleton has rows too, so wait for the ones you want.
export const rows = (page: Page, panel: string, state: "Open" | "Closed") =>
  page.evaluate(
    ([panel, state]) =>
      [...document.querySelectorAll<HTMLElement>(`[data-panel="${panel}"] [data-key*="#"]`)]
        .filter((row) => [...row.querySelectorAll<HTMLElement>("[data-tip]")].some((el) => el.dataset.tip!.includes(`\n${state}`)))
        .map((row) => Number(row.dataset.key!.split("#")[1]))
        .sort((a, b) => a - b),
    [panel, state],
  )
// What the shown repos say, of the picked ones when there are some.
export const inRepos = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>('[data-panel="repos"] [data-key]')]
    const picked = all.filter((row) => row.getAttribute("aria-pressed") === "true")
    return (picked.length ? picked : all).reduce((n, row) => n + Number(row.querySelector("[data-tip*=' today']")!.lastElementChild!.textContent), 0)
  })
