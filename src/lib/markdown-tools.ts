// What the buttons and keys of the writing box do to its text. Nothing in here knows about this app.

/** Put `text` in place of what is from `from` to `to`, then select `select`. */
export type Edit = { from: number; to: number; text: string; select: [number, number] }
export type Tool = "heading" | "bold" | "italic" | "strike" | "quote" | "code" | "codeBlock" | "link" | "bullets" | "numbers" | "tasks" | "table" | "details"

// As if it was typed, so the undo of the browser knows it.
export function change(field: HTMLTextAreaElement, { from, to, text, select }: Edit) {
  field.focus()
  field.setSelectionRange(from, to)
  const done = text ? document.execCommand("insertText", false, text) : from === to || document.execCommand("delete")
  if (!done) {
    field.setRangeText(text, from, to, "end")
    field.dispatchEvent(new InputEvent("input", { bubbles: true }))
  }
  field.setSelectionRange(...select)
}

const ITEM = /^(\s*(?:> ?)*\s*)(?:([-*+])|(\d{1,9})([.)]))(?: (\[[ xX]\]))?(?: +|$)/
const indentOf = (line: string) => /^ */.exec(line)![0].length
const isBlank = (line: string) => !line.trim()

const lineStart = (text: string, at: number) => (at ? text.lastIndexOf("\n", at - 1) + 1 : 0)
function linesAt(text: string, start: number, end: number) {
  const from = lineStart(text, start)
  // A selection that ends at the start of a line does not touch that line.
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end
  const to = text.indexOf("\n", last)
  return { from, to: to < 0 ? text.length : to }
}

/** The sign of the code block around this place, or "". */
export function fenceAt(text: string, at: number) {
  let fence = ""
  for (const line of text.slice(0, lineStart(text, at)).split("\n")) {
    const sign = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!sign) continue
    if (!fence) fence = sign[1]
    else if (sign[1][0] === fence[0] && sign[1].length >= fence.length && !sign[2].trim()) fence = ""
  }
  return fence
}

function wrap(text: string, start: number, end: number, sign: string): Edit {
  const marked = text.slice(start, end)
  if (marked.includes("\n")) {
    // A sign holds within one paragraph only, so each line gets its own.
    const parts = marked.split("\n").map((line) => /^(\s*(?:> ?)*(?:#{1,6} +)?(?:(?:[-*+]|\d+[.)]) +)?(?:\[[ xX]\] +)?)(.*?)(\s*)$/.exec(line)!)
    const on = (t: string) => t.length > sign.length * 2 && t.startsWith(sign) && t.endsWith(sign)
    const off = parts.every(([, , t]) => !t || on(t))
    const next = parts.map(([, before, t, after]) => before + (!t ? "" : off ? t.slice(sign.length, -sign.length) : on(t) ? t : sign + t + sign) + after).join("\n")
    return { from: start, to: end, text: next, select: [start, start + next.length] }
  }
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  const at = [start, end]
  // Without a selection it is about the word.
  if (start === end) {
    while (/[\p{L}\p{N}]/u.test(text[start - 1] ?? "")) start--
    while (/[\p{L}\p{N}]/u.test(text[end] ?? "")) end++
  }
  const n = sign.length
  const word = text.slice(start, end)
  // One * is not half of a **.
  const isOwn = (i: number, step: number) => n > 1 || text[i + step] !== sign
  if (text.slice(start - n, start) === sign && text.slice(end, end + n) === sign && isOwn(start - n, -1) && isOwn(end, 1))
    return { from: start - n, to: end + n, text: word, select: [at[0] - n, at[1] - n] }
  if (word.length > n * 2 && word.startsWith(sign) && word.endsWith(sign) && (n > 1 || word[1] !== sign))
    return { from: start, to: end, text: word.slice(n, -n), select: [start, end - n * 2] }
  return { from: start, to: end, text: sign + word + sign, select: [at[0] + n, at[1] + n] }
}

function code(text: string, start: number, end: number): Edit {
  const marked = text.slice(start, end)
  if (marked.includes("\n")) return codeBlock(text, start, end)
  if (!marked.includes("`") || /^`[^`]+`$/.test(marked)) return wrap(text, start, end, "`")
  const sign = "`".repeat(longest(marked) + 1)
  return { from: start, to: end, text: `${sign} ${marked} ${sign}`, select: [start + sign.length + 1, start + sign.length + 1 + marked.length] }
}
const longest = (text: string) => Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))

// A block needs an empty line before and after it.
function block(text: string, start: number, end: number, make: (marked: string) => { text: string; select: [number, number] }): Edit {
  while (start < end && text[start] === "\n") start++
  while (end > start && text[end - 1] === "\n") end--
  const made = make(text.slice(start, end))
  const before = text.slice(0, start).replace(/[ \t]+$/, "")
  const after = text.slice(end)
  const lead = !before || before.endsWith("\n\n") || before === "\n" ? "" : before.endsWith("\n") ? "\n" : "\n\n"
  const trail = !after || after.startsWith("\n\n") || after === "\n" ? "" : after.startsWith("\n") ? "\n" : "\n\n"
  const at = start + lead.length
  return { from: start, to: end, text: lead + made.text + trail, select: [at + made.select[0], at + made.select[1]] }
}
const codeBlock = (text: string, start: number, end: number) =>
  block(text, start, end, (marked) => {
    const fence = "`".repeat(Math.max(3, longest(marked) + 1))
    // The name of the language comes next.
    return { text: `${fence}\n${marked}\n${fence}`, select: [fence.length, fence.length] }
  })
const table = (text: string, start: number, end: number) =>
  block(text, start, end, (marked) => {
    const first = marked.replaceAll("\n", " ").trim() || "Column 1"
    return { text: `| ${first} | Column 2 |\n| --- | --- |\n|  |  |\n|  |  |`, select: [2, 2 + first.length] }
  })

/** A copied table as Markdown, or null when what was copied is more than one table, or not a table of data. */
export function pastedTable(html: string, text: string, start: number, end: number): Edit | null {
  if (!/<table/i.test(html) || fenceAt(text, start)) return null
  const { body } = new DOMParser().parseFromString(html, "text/html")
  for (const part of body.querySelectorAll("style, script, title")) part.remove()
  const found = body.querySelector("table")
  if (!found) return null
  const rows = [...found.rows].map((row) => [...row.cells].map((cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim().replaceAll("|", "\\|")))
  found.remove()
  const wide = Math.max(0, ...rows.map((row) => row.length))
  if (wide < 2 || body.textContent?.trim()) return null
  const line = (row: string[]) => `| ${Array.from({ length: wide }, (_, i) => row[i] ?? "").join(" | ")} |`
  const made = [line(rows[0]), line(Array(wide).fill("---")), ...rows.slice(1).map(line)].join("\n")
  return block(text, start, end, () => ({ text: made, select: [made.length, made.length] }))
}
const details = (text: string, start: number, end: number) =>
  block(text, start, end, (marked) => ({ text: `<details>\n<summary>Summary</summary>\n\n${marked}\n\n</details>`, select: [19, 26] }))

function link(text: string, start: number, end: number): Edit {
  const marked = text.slice(start, end)
  if (/^https?:\/\/\S+$/.test(marked)) return { from: start, to: end, text: `[](${marked})`, select: [start + 1, start + 1] }
  if (!marked) return { from: start, to: end, text: "[](url)", select: [start + 1, start + 1] }
  const at = start + marked.length + 3
  return { from: start, to: end, text: `[${marked}](url)`, select: [at, at + 3] }
}

// Every line that is touched gets the sign, or loses it when all of them have it.
function lines(text: string, start: number, end: number, has: (line: string) => boolean, off: (line: string) => string, on: (line: string, n: number) => string, all = false): Edit {
  const { from, to } = linesAt(text, start, end)
  const before = text.slice(from, to).split("\n")
  const counts = (line: string) => all || before.length === 1 || !isBlank(line)
  const isOn = before.every((line) => !counts(line) || has(line))
  let n = 0
  const after = before.map((line) => (!counts(line) ? line : isOn ? off(line) : has(line) ? (n++, line) : on(line, ++n)))
  let next = after.join("\n")
  // The line below would become part of a list or quote.
  const below = text.slice(to + 1).split("\n", 1)[0]
  if (!isOn && to < text.length && !isBlank(below) && !has(below) && !/^#{1,6} /.test(next) && !ITEM.test(below)) next += "\n"
  if (start !== end) return { from, to, text: next, select: [from, from + next.trimEnd().length] }
  const at = Math.max(from, start + after[0].length - before[0].length)
  return { from, to, text: next, select: [at, at] }
}
const list = (text: string, start: number, end: number, kind: "bullets" | "numbers" | "tasks") =>
  lines(
    text,
    start,
    end,
    (line) => {
      const item = ITEM.exec(line)
      return !!item && (item[5] ? "tasks" : item[3] ? "numbers" : "bullets") === kind
    },
    (line) => line.replace(ITEM, "$1"),
    (line, n) => {
      const item = ITEM.exec(line)
      const lead = item?.[1] ?? /^\s*(?:> ?)*/.exec(line)![0]
      return `${lead}${kind === "numbers" ? `${n}. ` : kind === "tasks" ? "- [ ] " : "- "}${line.slice(item?.[0].length ?? lead.length)}`
    },
  )

const TOOLS: Record<Tool, (text: string, start: number, end: number) => Edit> = {
  bold: (...at) => wrap(...at, "**"),
  italic: (...at) => wrap(...at, "_"),
  strike: (...at) => wrap(...at, "~~"),
  code,
  codeBlock,
  link,
  table,
  details,
  heading: (...at) => lines(...at, (line) => /^#{1,6} /.test(line), (line) => line.replace(/^#{1,6} +/, ""), (line) => `### ${line}`),
  quote: (...at) => lines(...at, (line) => line.startsWith(">"), (line) => line.replace(/^> ?/, ""), (line) => (line ? `> ${line}` : ">"), true),
  bullets: (...at) => list(...at, "bullets"),
  numbers: (...at) => list(...at, "numbers"),
  tasks: (...at) => list(...at, "tasks"),
}
export const edit = (tool: Tool, field: HTMLTextAreaElement) => TOOLS[tool](field.value, field.selectionStart, field.selectionEnd)

/** Enter goes on with a list, and ends it on an item without text. */
export function enter(text: string, at: number): Edit | null {
  const { from, to } = linesAt(text, at, at)
  const line = text.slice(from, to)
  const item = ITEM.exec(line)
  if (!item || at - from < item[0].length || fenceAt(text, at)) return null
  const [all, lead, bullet, number, sign, box] = item
  if (isBlank(line.slice(all.length))) {
    const left = lead.trim() ? lead : ""
    return { from, to, text: left, select: [from + left.length, from + left.length] }
  }
  const next = `\n${lead}${bullet ?? `${Number(number) + 1}${sign}`} ${box ? "[ ] " : ""}`
  return { from: at, to: at, text: next, select: [at + next.length, at + next.length] }
}

const contentOf = (line: string) => {
  const item = ITEM.exec(line)
  return item ? item[1].length + (item[2] ?? item[3] + item[4]).length + 1 : 0
}
// The number that comes next in the list at this depth.
function numberAt(above: string[], indent: number) {
  for (const line of above.toReversed()) {
    const item = ITEM.exec(line)
    if (!item || indentOf(line) > indent) continue
    return indentOf(line) === indent && item[3] ? Number(item[3]) + 1 : 1
  }
  return 1
}

/** Tab moves list items and several lines to the right, Shift and Tab to the left. Null where Tab goes to the next field. */
export function indent(text: string, start: number, end: number, back: boolean): Edit | null {
  const { from, to } = linesAt(text, start, end)
  const marked = text.slice(from, to).split("\n")
  const above = text.slice(0, Math.max(0, from - 1)).split("\n")
  const isList = ITEM.test(marked[0])
  const isCode = !!fenceAt(text, start)
  if (!isList && !isCode && marked.length === 1) return null
  if (isCode && !back && start === end) return { from: start, to: start, text: "  ", select: [start + 2, start + 2] }
  const now = indentOf(marked[0])
  let by = back ? -Math.min(2, now) : 2
  if (isList && !isCode) {
    const items = above.filter((line) => ITEM.test(line))
    if (back) {
      // To the depth of the item it belongs to.
      const parent = items.findLast((line) => indentOf(line) < now)
      by = (parent ? indentOf(parent) : 0) - now
    } else {
      const before = items.findLast((line) => indentOf(line) <= now)
      // The first item of a list belongs to nothing.
      by = before ? Math.max(0, contentOf(before) - now) : 0
    }
  }
  if (!by) return back ? null : { from: start, to: start, text: "", select: [start, end] }
  const next = marked.map((line) => (isBlank(line) ? line : by > 0 ? " ".repeat(by) + line : line.slice(Math.min(-by, indentOf(line)))))
  const item = isList && !isCode && ITEM.exec(next[0])
  if (item && item[3]) next[0] = item[1] + numberAt(above, indentOf(next[0])) + next[0].slice(item[1].length + item[3].length)
  const result = next.join("\n")
  if (start !== end) return { from, to, text: result, select: [from, from + result.length] }
  const at = Math.max(from, start + next[0].length - marked[0].length)
  return { from, to, text: result, select: [at, at] }
}

export type Kind = "tools" | "people" | "refs" | "emoji" | "language"
export type Trigger = { kind: Kind; from: number; to: number; query: string }
const SIGNS: [Kind, RegExp][] = [
  ["tools", /(?:^|[\s([{])(\/([a-z-]*))$/i],
  ["people", /(?:^|[\s([{])(@([\w-]*))$/],
  ["refs", /(?:^|[\s([{])(#([\p{L}\p{N}_.-]*))$/u],
  ["emoji", /(?:^|[\s([{])(:([a-z0-9_+-]{2,}))$/i],
]

/** What is being typed before the caret: a menu, a name, a number, an emoji or the language of a code block. */
export function triggerAt(text: string, at: number): Trigger | null {
  const line = text.slice(lineStart(text, at), at)
  const fence = fenceAt(text, at)
  const language = /^ {0,3}`{3,}([\w+#.-]*)$/.exec(line)
  if (language) return fence ? null : { kind: "language", from: at - language[1].length, to: at, query: language[1] }
  if (fence || (line.match(/`/g)?.length ?? 0) % 2) return null
  for (const [kind, sign] of SIGNS) {
    const found = sign.exec(line)
    if (found) return { kind, from: at - found[1].length, to: at, query: found[2] }
  }
  return null
}
