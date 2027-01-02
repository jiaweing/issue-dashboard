import { expect, type Locator, type Page, test } from "@playwright/test"

const at = new Date().toISOString()
const REPO = "acme/mine"
const LABELS = ["bug", "later"].map((name) => ({ name, color: "0e8a16" }))
const issue = { repo: REPO, number: 1, title: "First words", url: `https://github.com/${REPO}/issues/1`, state: "OPEN", what: "opened", createdAt: at, updatedAt: at, closedAt: null, by: "friend", labels: [], comments: 1 }
const repos = [{ name: REPO, url: `https://github.com/${REPO}`, isPrivate: false, open: 1, updatedAt: at, opened: 1, closed: 0 }]
// Everything that an editor likes to tidy up.
const LONG = ["Steps  ", "* one", "+ two", "", "| a | b |", "|:-|--:|", "| 1 | `x\\|y` |", "", "- [ ] open", "- [X] done", "", "<!-- keep me -->", "<details><summary>More</summary>", "", "![shot](https://example.com/a.png)", "", "</details>", "", "> [!NOTE]", "> __bold__ and *soft*", "", "", "\tcode", "1) last"].join("\r\n")
const TEMPLATES = [
  { name: "bug.md", text: "---\nname: Bug\nabout: Something is broken\ntitle: '[Bug] '\nlabels: bug, unknown\nassignees: ''\n---\n\n## What happens\n" },
  { name: "idea.yml", text: "name: Idea\ndescription: Something new\nbody:\n  - type: markdown\n    attributes:\n      value: Thanks\n  - type: textarea\n    attributes:\n      label: The idea\n      description: In a few words\n" },
]
const PREVIEW = `<div class="markdown-alert markdown-alert-tip"><p class="markdown-alert-title">Tip</p><p>Look here</p></div><pre lang="suggestion"><code>x = 1</code></pre><img src="x" onerror="alert(1)" alt="shot">`
type Task = { do: string; body?: string; mark?: string; title?: string; labels?: string[] }

// An issue that may be changed, with one comment of your own. Nothing reaches GitHub.
async function open(page: Page, baseURL: string, { width = 1440, others = [] as string[] } = {}) {
  const tasks: Task[] = []
  const asks: { what: string; text?: string }[] = []
  await page.setViewportSize({ width, height: 800 })
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(baseURL).origin) return route.abort()
    if (url.pathname === "/api/me") return route.fulfill({ json: { can: true, me: { tag: "tag-1", login: "me", picture: "", accounts: ["me"] }, manage: "" } })
    if (url.pathname === "/api/state") return route.fulfill({ json: { at: new Date().toISOString(), error: null, v: "1-public", state: { repos, updates: [issue], closed: [] } } })
    if (url.pathname === "/api/issue") return route.fulfill({ json: { ...issue, html: "<p>The text of it</p>", total: 1, before: null, comments: [{ id: "c", by: "me", at, url: `${issue.url}#issuecomment-55`, html: "<p>Mine</p>" }] } })
    if (url.pathname !== "/api/my/do") return url.pathname.startsWith("/api/") ? route.fulfill({ status: 404, body: "" }) : route.continue()
    const { ask, tasks: sent } = route.request().postDataJSON()
    if (sent) {
      tasks.push(...sent)
      return route.fulfill({ json: { results: sent.map((t: Task) => (t.do === "create" ? { number: 1 } : {})) } })
    }
    asks.push(ask)
    const answers: Record<string, unknown> = {
      me: { me: "me", picture: "u/1" },
      repos: [REPO, ...others].map((name) => ({ name, isPrivate: false })),
      options: { labels: LABELS, people: ["me", "another"] },
      comment: { body: LONG },
      body: { body: LONG },
      preview: { html: PREVIEW },
      refs: [{ number: 7, title: "A round wheel", state: "OPEN", isPull: false }, { number: 8, title: "Square wheels", state: "MERGED", isPull: true }],
      templates: TEMPLATES,
    }
    return route.fulfill({ json: answers[ask.what] })
  })
  const ready = page.waitForResponse((r) => r.url().endsWith("/api/my/do") && !!r.request().postData()?.includes('"repos"'))
  await page.goto("/")
  await ready
  await expect(page.locator("[data-list] [data-key^=acme]").first()).toBeAttached()
  await page.keyboard.press("g")
  await page.keyboard.press("u")
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.key ?? "")).toBe(`${REPO}#1`)
  await page.keyboard.press("Enter")
  const panel = page.locator("[data-issue]")
  await expect(panel).toContainText("The text of it")
  const box = panel.locator("[data-reply]").getByRole("textbox", { name: "Comment" })
  await expect(box).toBeVisible()
  return { tasks, asks, panel, box }
}
const rows = (page: Page) => page.getByRole("listbox", { name: "Suggestions" }).getByRole("option")
// As from another page, where the clipboard has more than one kind of the same thing.
const paste = (box: Locator, data: Record<string, string>) =>
  box.evaluate((el, data) => {
    const clipboardData = new DataTransfer()
    for (const [type, text] of Object.entries(data)) clipboardData.setData(type, text)
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
  }, data)

test("a text keeps everything that was not edited", async ({ page, baseURL }) => {
  const { tasks, panel } = await open(page, baseURL!)
  await panel.getByRole("button", { name: "Edit comment" }).click()
  const comment = panel.locator("[data-edit]").getByRole("textbox", { name: "Comment" })
  await expect(comment).toBeFocused()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(" and more")
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect.poll(() => tasks).toMatchObject([{ do: "editComment", comment: 55, body: `${LONG} and more` }])
  await expect(panel.locator("[data-edit]")).toHaveCount(0)

  // Saved without a change, nothing is sent.
  await panel.getByRole("button", { name: "Edit text" }).click()
  const text = panel.getByRole("textbox", { name: "Description" })
  await expect(text).toBeFocused()
  await panel.getByRole("button", { name: "Save" }).click()
  await expect(text).toHaveCount(0)
  expect(tasks).toHaveLength(1)

  await panel.getByRole("button", { name: "Edit text" }).click()
  await expect(text).toBeFocused()
  await page.keyboard.press("ControlOrMeta+Home")
  await page.keyboard.type("Top")
  await page.keyboard.press("Enter")
  await panel.getByRole("button", { name: "Save" }).click()
  await expect.poll(() => tasks.at(-1)).toMatchObject({ do: "body", body: `Top\r\n${LONG}`, mark: expect.stringMatching(/^\w+-\w+-\w+$/) })
})

test("buttons, keys, lists and what is pasted", async ({ page, baseURL }) => {
  const { panel, box } = await open(page, baseURL!)
  await box.fill("word")
  await page.keyboard.press("ControlOrMeta+a")
  for (const [key, text] of [["b", "**word**"], ["i", "_word_"], ["e", "`word`"]]) {
    await page.keyboard.press(`ControlOrMeta+${key}`)
    await expect(box).toHaveValue(text)
    await page.keyboard.press(`ControlOrMeta+${key}`)
    await expect(box).toHaveValue("word")
  }
  await page.keyboard.press("ControlOrMeta+k")
  await page.keyboard.type("https://example.com")
  await expect(box).toHaveValue("[word](https://example.com)")
  await expect(page.getByRole("dialog")).toHaveCount(1)
  // The browser's own undo knows what the buttons did.
  await page.keyboard.press("ControlOrMeta+z")
  await expect(box).not.toHaveValue("[word](https://example.com)")

  const tool = (name: string) => panel.locator("[data-reply]").getByRole("button", { name, exact: true })
  const made: [string, string][] = [
    ["Heading", "### word"], ["Strikethrough", "~~word~~"], ["Quote", "> word"], ["Bulleted list", "- word"], ["Numbered list", "1. word"], ["Table", "| word | Column 2 |\n| --- | --- |\n|  |  |\n|  |  |"],
    ["Collapsible part", "<details>\n<summary>Summary</summary>\n\nword\n\n</details>"], ["Code block", "```\nword\n```"],
  ]
  for (const [name, text] of made) {
    await box.fill("word")
    await page.keyboard.press("ControlOrMeta+a")
    await tool(name).click()
    await expect(box).toHaveValue(text)
  }
  // The language comes next.
  await page.keyboard.type("py")
  await expect(rows(page)).toHaveCount(1)
  await page.keyboard.press("Enter")
  await expect(box).toHaveValue("```python\nword\n```")

  await box.fill("one")
  await tool("Task list").click()
  await page.keyboard.press("Enter")
  await page.keyboard.type("two")
  await page.keyboard.press("Tab")
  await page.keyboard.press("Enter")
  await expect(box).toHaveValue("- [ ] one\n  - [ ] two\n  - [ ] ")
  await page.keyboard.press("Enter")
  await page.keyboard.type("end")
  await expect(box).toHaveValue("- [ ] one\n  - [ ] two\nend")

  await box.fill("site")
  await page.keyboard.press("ControlOrMeta+a")
  await paste(box, { "text/plain": "https://example.com/a" })
  await expect(box).toHaveValue("[site](https://example.com/a)")
  // Alone, and as Windows and Excel put it on the clipboard.
  const table = "<table><tr><th>a</th><th>b|c</th></tr><tr><th>1</th><td>2\n 3</td></tr></table>"
  for (const html of [table, `<html>\r\n<head><style>td { color: red }</style></head>\r\n<body>\r\n<!--StartFragment-->${table}<!--EndFragment-->\r\n</body>\r\n</html>`]) {
    await box.fill("Look")
    await paste(box, { "text/plain": "a b", "text/html": html })
    await expect(box).toHaveValue("Look\n\n| a | b\\|c |\n| --- | --- |\n| 1 | 2 3 |")
  }
})

test("menus for tools, people, issues and emoji", async ({ page, baseURL }) => {
  const { panel, box } = await open(page, baseURL!)
  await box.focus()
  await page.keyboard.type("/tab")
  await expect(rows(page)).toHaveText([/Table/])
  await page.keyboard.press("Enter")
  await expect(box).toHaveValue(/^\| Column 1 \|/)

  await box.fill("")
  await page.keyboard.type("Ask @")
  // Whoever is in the issue comes first.
  await expect(rows(page).first()).toContainText("friend")
  await page.keyboard.type("an")
  await expect(rows(page)).toHaveText([/another/])
  await page.keyboard.press("Tab")
  await page.keyboard.type("about #wheel")
  await expect(rows(page)).toHaveCount(2)
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await page.keyboard.type(":rocket")
  await rows(page).first().click()
  await expect(box).toHaveValue("Ask @another about #8 🚀 ")

  // One step back at a time: the menu, then the issue.
  await page.keyboard.type("@")
  await expect(rows(page).first()).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(rows(page)).toHaveCount(0)
  await expect(box).toBeFocused()
  await expect(box).toHaveValue("Ask @another about #8 🚀 @")
  await page.keyboard.press("Escape")
  await expect(panel).toHaveCount(0)
})

test("the preview looks as on GitHub and is cleaned", async ({ page, baseURL }) => {
  const { asks, panel, box } = await open(page, baseURL!)
  await box.fill("Some text")
  await page.keyboard.press("ControlOrMeta+Shift+P")
  const look = panel.getByRole("region", { name: "Preview" })
  await expect(look).toContainText("Look here")
  expect(asks.at(-1)).toEqual({ what: "preview", repo: REPO, text: "Some text" })
  expect(await look.locator("img").getAttribute("onerror")).toBeNull()
  const looks = await look.evaluate((el) => {
    const of = (at: string, part?: string) => getComputedStyle(el.querySelector(at)!, part)
    return { back: of(".markdown-alert").backgroundColor, icon: of(".markdown-alert-title", "::before").maskImage, head: of("pre", "::before").content }
  })
  expect(looks.back).not.toBe("rgba(0, 0, 0, 0)")
  expect(looks.icon).toContain("svg")
  expect(looks.head).toBe('"Suggested change"')
  await page.keyboard.press("Escape")
  await expect(look).toHaveCount(0)
  await expect(box).toBeFocused()
  await expect(box).toHaveValue("Some text")
  await expect(panel).toBeVisible()
})

test("text that is not sent is there after a refresh", async ({ page, baseURL }) => {
  const { tasks, panel, box } = await open(page, baseURL!)
  await box.fill("Half a thought")
  await panel.getByRole("button", { name: "Edit comment" }).click()
  const edit = panel.locator("[data-edit]").getByRole("textbox")
  await expect(edit).toBeFocused()
  await edit.fill("Another text")
  await page.reload()
  await expect(box).toHaveValue("Half a thought")
  await panel.getByRole("button", { name: "Edit comment" }).click()
  await expect(edit).toHaveValue("Another text")
  await panel.getByRole("button", { name: "Cancel" }).click()
  await panel.getByRole("button", { name: "Edit comment" }).click()
  await expect(edit).toHaveValue(LONG.replaceAll("\r\n", "\n"))
  await panel.getByRole("button", { name: "Cancel" }).click()

  await page.keyboard.press("c")
  const form = page.getByRole("dialog", { name: "New issue" })
  await form.getByRole("textbox", { name: "Title" }).fill("A new one")
  await form.getByRole("textbox", { name: "Description" }).fill("With a text")
  await page.reload()
  await expect(box).toHaveValue("Half a thought")
  await expect(panel.getByRole("button", { name: "Edit text" })).toBeVisible()
  await page.keyboard.press("c")
  await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue("A new one")
  await expect(form.getByRole("textbox", { name: "Description" })).toHaveValue("With a text")
  expect(tasks).toEqual([])
})

test("the box lines up with the text and the comments", async ({ page, baseURL }) => {
  const { panel } = await open(page, baseURL!)
  const edges = async (at: Locator) => {
    const { x, width } = (await at.boundingBox())!
    return [Math.round(x), Math.round(x + width)]
  }
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 800 })
    const box = panel.locator("[data-reply] [data-writing]")
    await expect(box.getByRole("toolbar").locator("img, span.rounded-full")).toBeVisible()
    await expect(async () => {
      const comment = await edges(panel.locator("article").first())
      expect(await edges(box)).toEqual(comment)
      expect((await edges(panel.getByText("The text of it")))[0]).toBe(comment[0])
    }).toPass()
  }
})

test("a new issue from a template", async ({ page, baseURL }) => {
  const { tasks } = await open(page, baseURL!)
  await page.keyboard.press("c")
  const form = page.getByRole("dialog", { name: "New issue" })
  const title = form.getByRole("textbox", { name: "Title" })
  const text = form.getByRole("textbox", { name: "Description" })
  const choose = async (name: RegExp) => {
    await page.getByRole("button", { name: /^Template/ }).click()
    await page.getByRole("button", { name }).click()
  }
  await choose(/^Idea/)
  await expect(text).toHaveValue("### The idea\n\n<!-- In a few words -->")
  // One template takes the place of the other as long as nothing was written.
  await choose(/^Bug/)
  await expect(title).toHaveValue("[Bug]")
  await expect(text).toHaveValue("## What happens\n")
  await expect(form.getByRole("button", { name: /^Labels/ })).toContainText("bug")
  await title.fill("[Bug] It stops")
  await text.fill("It stops")
  await text.press("ControlOrMeta+Enter")
  await expect.poll(() => tasks).toMatchObject([{ do: "create", title: "[Bug] It stops", body: "It stops", labels: ["bug"] }])
  await expect(form).toHaveCount(0)
})

test("the new issue form has the same space everywhere", async ({ page, baseURL }) => {
  await open(page, baseURL!)
  await page.keyboard.press("c")
  const form = page.getByRole("dialog", { name: "New issue" })
  const create = form.getByRole("button", { name: "Create" })
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 800 })
    const title = form.getByRole("textbox", { name: "Title" })
    await title.fill("A title")
    await expect(async () => {
      const at = async (el: Locator) => (await el.boundingBox())!
      const [all, name, box, rows, last, button] = await Promise.all([form, title, form.locator("[data-writing]"), form.getByRole("button", { name: /^Repo/ }), form.getByRole("button", { name: /^Assignees/ }), create].map(at))
      const space = width > 768 ? 20 : 16
      for (const field of [name, box, rows]) expect([field.x - all.x, all.x + all.width - field.x - field.width].map(Math.round)).toEqual([space, space])
      expect([box.y - name.y - name.height, rows.y - box.y - box.height].map(Math.round)).toEqual([16, 16])
      // At the bottom right, or at the top where the keyboard of a phone does not cover it.
      if (width > 768) {
        expect([all.x + all.width - button.x - button.width, all.y + all.height - button.y - button.height].map(Math.round)).toEqual([20, 20])
        expect(Math.round(button.y - last.y - last.height)).toBe(16)
      } else expect(Math.round(name.y - button.y - button.height)).toBe(16)
    }).toPass()
  }
})

test("the repo that is typed comes first", async ({ page, baseURL }) => {
  await open(page, baseURL!, { others: ["titantf/.github", "titantf/games", "titantf/titan", "titantf/titan-maps", "other/my-titan"] })
  await page.keyboard.press("c")
  await page.getByRole("dialog", { name: "New issue" }).getByRole("button", { name: /^Repo/ }).click()
  const picker = page.getByRole("dialog", { name: "New issue in" })
  const search = picker.getByRole("combobox", { name: "Search repos" })
  await search.fill("titan")
  await expect(picker.getByRole("option")).toHaveText([/^titantitantf/, /^titan-maps/, /^my-titan/, /^\.github/, /^games/])
  await search.press("Enter")
  await expect(page.getByRole("dialog", { name: "New issue" }).getByRole("button", { name: /^Repo/ })).toContainText("titan")
})

test("on a phone", async ({ page, baseURL }) => {
  const { panel, box } = await open(page, baseURL!, { width: 390 })
  const bar = panel.locator("[data-reply]").getByRole("toolbar", { name: "Format" })
  for (const button of await bar.getByRole("button").all()) {
    const size = (await button.boundingBox())!
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44)
  }
  const inside = async () => (await bar.boundingBox())!.x + (await bar.boundingBox())!.width <= 390
  expect(await inside()).toBe(true)

  await box.fill("")
  await bar.getByRole("button", { name: "Insert" }).click()
  const insert = page.getByRole("dialog", { name: "Insert" })
  await expect(insert.getByText("GitHub takes no files from apps")).toBeVisible()
  await insert.getByRole("button", { name: "Task list" }).click()
  await expect(insert).toHaveCount(0)
  await expect(box).toBeFocused()
  await page.keyboard.type("ask @")
  const people = page.getByRole("dialog", { name: "Mention a person" })
  // The name is beside the picture.
  await expect(people.getByText("another", { exact: true })).toHaveCSS("text-align", "left")
  await people.getByRole("button", { name: "another" }).click()
  await expect(people).toHaveCount(0)
  await expect(box).toBeFocused()
  await expect(box).toHaveValue("- [ ] ask @another ")
  await bar.getByRole("button", { name: "Preview" }).click()
  await expect(panel.getByRole("region", { name: "Preview" })).toContainText("Look here")
  await bar.getByRole("button", { name: "Write" }).click()
  await expect(box).toBeFocused()
})
