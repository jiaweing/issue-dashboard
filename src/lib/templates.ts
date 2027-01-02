import type { Answers } from "../../actions.mjs"
import { plain } from "@/lib/endings"

// GitHub's templates for issues: Markdown with a head of settings, or a form in YAML. A form becomes a text with the same headings.

export type Template = { id: string; name: string; about: string; title: string; body: string; labels: string[]; people: string[] }

type Head = { name?: unknown; about?: unknown; description?: unknown; title?: unknown; labels?: unknown; assignees?: unknown; body?: unknown }
type Field = { type?: string; attributes?: { label?: string; description?: string; placeholder?: string; value?: string; render?: string; options?: (string | { label?: string })[] } }

const textOf = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "")
const namesOf = (v: unknown) => (Array.isArray(v) ? v.map(textOf) : textOf(v).split(",").map((n) => n.trim())).filter(Boolean)
const hint = (...parts: (string | undefined)[]) => {
  const text = parts.filter(Boolean).join(" ").replace(/\s+/g, " ").replaceAll("-->", "").trim()
  return text && `<!-- ${text} -->`
}

function partOf({ type, attributes: a }: Field) {
  // This text only helps to fill in the form. GitHub leaves it out of the issue.
  if (!a || type === "markdown") return ""
  const options = (a.options ?? []).map((o) => textOf(typeof o === "object" ? o?.label : o)).filter(Boolean)
  const value = plain(a.value ?? "").trim()
  const content =
    type === "checkboxes" ? options.map((o) => `- [ ] ${o}`).join("\n")
    : type === "dropdown" ? hint(a.description, `One of: ${options.join(", ")}`)
    : [hint(a.description, !value ? a.placeholder : undefined), a.render ? `\`\`\`${a.render}\n${value}\n\`\`\`` : value].filter(Boolean).join("\n")
  return [a.label && `### ${a.label}`, content].filter(Boolean).join("\n\n")
}

export async function readTemplate({ name: file, text }: Answers["templates"][number]): Promise<Template | null> {
  const { parse } = await import("yaml")
  const isForm = /\.ya?ml$/i.test(file)
  const [, top, rest] = isForm ? ["", text, ""] : (/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/.exec(plain(text)) ?? ["", "", plain(text)])
  let head: Head
  try {
    head = (top && parse(top)) || {}
  } catch {
    return null
  }
  if (typeof head !== "object" || (isForm && !Array.isArray(head.body))) return null
  return {
    id: file,
    name: textOf(head.name) || file.replace(/\.\w+$/, "").replace(/[_-]+/g, " "),
    about: textOf(head.about ?? head.description),
    title: textOf(head.title),
    body: isForm ? (head.body as Field[]).map((f) => partOf(f ?? {})).filter(Boolean).join("\n\n") : rest.replace(/^\n+/, ""),
    labels: namesOf(head.labels),
    people: namesOf(head.assignees),
  }
}
