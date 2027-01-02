import { type Issue, keyOf, ownerOf, type Repo, type State, short } from "@/lib/issues"

// A rule says which cards stay. It is kept as the text that people type, such as `-repo:acme/site label:bug updated:>7d`.
// `in` holds the panels that it is used in, or WHOLE for the whole board.
export type Rule = { id: string; name?: string; text: string; in: string[]; off?: boolean }
export const WHOLE = "board"
export const MAX = { rules: 100, text: 2000, name: 60, places: 30, parts: 100, depth: 8 }

export const FIELDS = {
  repo: "Repo",
  owner: "Owner",
  label: "Label",
  type: "Type",
  priority: "Priority",
  effort: "Effort",
  state: "State",
  assignee: "Assignee",
  author: "Author",
  person: "Person",
  title: "Title",
  created: "Age",
  updated: "Last change",
}
export type Field = keyof typeof FIELDS
const ALIASES: Record<string, Field> = { is: "state", org: "owner", user: "owner", age: "created", involves: "person" }
const KINDS = ["type", "priority", "effort"] as const
const isKind = (field: string): field is (typeof KINDS)[number] => (KINDS as readonly string[]).includes(field)
export const isTime = (field: Field) => field === "created" || field === "updated"
// Where "none" is an answer.
export const canBeNone = (field: Field) => ["label", "type", "priority", "effort", "assignee", "author", "person"].includes(field)

// `is` one of the values, `has` one of them in its text, `over` or `under` an age. An empty value means "none".
export type Cond = { field: Field; op: "is" | "has" | "over" | "under"; not: boolean; values: string[] }
export type Group = { join: "all" | "any" | "none"; of: Part[] }
export type Part = Cond | Group
export const isGroup = (part: Part): part is Group => "join" in part

export const opsOf = (field: Field): Record<string, string> =>
  isTime(field) ? { over: "older than", under: "newer than" } : field === "title" ? { has: "contains", "has not": "does not contain" } : { is: "is", "is not": "is not", ...(field !== "state" && { has: "contains", "has not": "does not contain" }) }
export const opOf = (c: Cond) => (c.not ? `${c.op} not` : c.op)
export const withOp = (c: Cond, op: string): Cond => ({ ...c, op: op.split(" ")[0] as Cond["op"], not: op.endsWith(" not") })

export const UNITS = { h: "hours", d: "days", w: "weeks", mo: "months", y: "years" }
const HOURS = { h: 1, d: 24, w: 168, mo: 720, y: 8760 }
export function spanOf(value: string) {
  const [, n, unit] = /^(\d{1,4})(h|d|w|mo|y)$/.exec(value) ?? []
  return n ? { n: Number(n), unit: unit as keyof typeof UNITS } : null
}
const msOf = (value: string) => {
  const span = spanOf(value)
  return span ? span.n * HOURS[span.unit] * 3_600_000 : 0
}

// Text

export class Wrong extends Error {}

export const negate = (part: Part): Part =>
  !isGroup(part)
    ? part.op === "over" || part.op === "under"
      ? { ...part, op: part.op === "over" ? "under" : "over" }
      : { ...part, not: !part.not }
    : part.join === "all"
      ? { join: "any", of: part.of.map(negate) }
      : { join: part.join === "any" ? "none" : "any", of: part.of }

export function parse(text: string): Group {
  if (text.length > MAX.text) throw new Wrong("This rule is too long.")
  let at = 0
  let parts = 0
  const space = () => {
    while (/\s/.test(text[at] ?? "")) at++
  }
  const word = (w: string) => text.startsWith(w, at) && /^[\s(]/.test(text.slice(at + w.length) || " ")

  function value(stop: RegExp): { text: string; quoted: boolean } {
    if (text[at] !== '"') {
      const from = at
      while (at < text.length && !stop.test(text[at])) at++
      return { text: text.slice(from, at), quoted: false }
    }
    let found = ""
    for (at++; text[at] !== '"'; at++) {
      if (at >= text.length) throw new Wrong("A closing quote is missing.")
      if (text[at] === "\\") at++
      found += text[at] ?? ""
    }
    at++
    return { text: found, quoted: true }
  }

  function cond(): Cond {
    if (++parts > MAX.parts) throw new Wrong("This rule has too many parts.")
    const name = /^([A-Za-z]+):/.exec(text.slice(at, at + 20))?.[1]
    if (!name) {
      const found = value(/[\s()"]/).text
      if (!found) throw new Wrong("Something is missing between the quotes.")
      return { field: "title", op: "has", not: false, values: [found] }
    }
    const key = name.toLowerCase()
    const field = Object.hasOwn(FIELDS, key) ? (key as Field) : Object.hasOwn(ALIASES, key) ? ALIASES[key] : null
    if (!field) throw new Wrong(`There is no “${name}:”. Put quotes around a text to look for it in titles.`)
    at += name.length + 1
    if (isTime(field)) {
      const [all, sign, span] = /^([<>])=?([0-9a-z]+)/i.exec(text.slice(at)) ?? []
      if (!all || !spanOf(span.toLowerCase())) throw new Wrong(`Write ${name}:>7d for older than 7 days, or ${name}:<7d for newer. Also h, w, mo and y.`)
      at += all.length
      return { field, op: sign === ">" ? "over" : "under", not: false, values: [span.toLowerCase()] }
    }
    const has = text[at] === "~"
    if (has) at++
    const values: string[] = []
    do {
      if (values.length) at++
      const found = value(/[\s(),"]/)
      if (!found.text) throw new Wrong(`A value is missing after “${name}:”.`)
      const isNone = !found.quoted && !has && found.text.toLowerCase() === "none" && canBeNone(field)
      const one = isNone ? "" : field === "state" ? found.text.toLowerCase() : found.text
      if (field === "state" && one !== "open" && one !== "closed") throw new Wrong("A state is open or closed.")
      if (!values.includes(one)) values.push(one)
    } while (text[at] === ",")
    return { field, op: has || field === "title" ? "has" : "is", not: false, values }
  }

  function unit(depth: number): Part {
    if (depth > MAX.depth) throw new Wrong("There are too many groups inside each other.")
    if (word("NOT")) {
      at += 3
      space()
      return negate(unit(depth))
    }
    if (text[at] === "-") {
      at++
      if (at >= text.length || /\s/.test(text[at])) throw new Wrong("Something is missing after the minus.")
      return negate(unit(depth))
    }
    if (text[at] === "(") {
      at++
      const group = any(depth + 1)
      if (text[at] !== ")") throw new Wrong("A closing bracket is missing.")
      at++
      return group
    }
    return cond()
  }
  function all(depth: number): Part {
    const of: Part[] = []
    for (space(); at < text.length && text[at] !== ")" && !word("OR"); space()) {
      if (of.length && word("AND")) {
        at += 3
        space()
      }
      if (at < text.length && text[at] !== ")") of.push(unit(depth))
    }
    if (!of.length) throw new Wrong(depth || at < text.length ? "Something is missing here." : "Something is missing at the end.")
    return of.length === 1 ? of[0] : { join: "all", of }
  }
  function any(depth: number): Part {
    const of = [all(depth)]
    while (word("OR")) {
      at += 2
      of.push(all(depth))
    }
    return of.length === 1 ? of[0] : { join: "any", of }
  }

  if (!text.trim()) return { join: "all", of: [] }
  const found = any(0)
  if (at < text.length) throw new Wrong("There is a closing bracket too much.")
  return isGroup(found) ? found : { join: "all", of: [found] }
}

const quoted = (value: string) => (value === "" ? "none" : /[\s(),"\\]|^~|^none$/i.test(value) ? `"${value.replace(/[\\"]/g, "\\$&")}"` : value)
function printCond({ field, op, not, values }: Cond) {
  const sign = op === "over" ? ">" : op === "under" ? "<" : op === "has" && field !== "title" ? "~" : ""
  return `${not ? "-" : ""}${field}:${sign}${values.map(quoted).join(",")}`
}
// What is not filled in yet is left out.
const filled = (part: Part): boolean => (isGroup(part) ? part.of.some(filled) : part.values.length > 0)
function printPart(part: Part): string {
  if (!isGroup(part)) return printCond(part)
  const of = part.of.filter(filled)
  if (of.length === 1) return printPart(part.join === "none" ? negate(of[0]) : of[0])
  return part.join === "none" ? `-(${of.map(printPart).join(" OR ")})` : `(${of.map(printPart).join(part.join === "any" ? " OR " : " ")})`
}
export function print(group: Group): string {
  const of = group.of.filter(filled)
  if (!of.length) return ""
  const text = printPart(group)
  return group.join === "none" || of.length === 1 ? text : text.slice(1, -1)
}

// Cards

// What is known about a card. What is left out is unknown, and then a rule does not count against it.
export type Facts = { repo: string; labels?: string[]; state?: string; author?: string; assignees?: string[]; people?: string[]; title?: string; created?: number; updated?: number }

// Who has to do with an issue: who opened it, who it is assigned to and who commented last.
export const peopleOf = (i: Issue) => [...new Set([i.by, ...(i.people ?? []), i.comment?.by].filter((n) => !!n))] as string[]

const labelsOf = (i: Issue) => (i.labels ?? []).map((l) => l.name)
export const factsOf = (i: Issue): Facts => ({
  repo: i.repo,
  labels: labelsOf(i),
  state: i.state,
  author: i.by ?? "",
  assignees: i.people ?? [],
  people: peopleOf(i),
  title: i.title,
  created: Date.parse(i.createdAt ?? i.updatedAt),
  updated: Date.parse(i.updatedAt),
})

const ofKind = (labels: string[], kind: string) =>
  labels.flatMap((l) => {
    const at = l.search(/[:/]/)
    return at > 0 && l.slice(0, at).trim().toLowerCase() === kind ? [l.slice(at + 1).trim()] : []
  })
function valuesIn(f: Facts, field: Field): string[] | undefined {
  if (field === "repo") return [f.repo]
  if (field === "owner") return [ownerOf(f.repo)]
  if (field === "label") return f.labels
  if (isKind(field)) return f.labels && ofKind(f.labels, field)
  if (field === "assignee") return f.assignees
  if (field === "person") return f.people
  const one = field === "title" ? f.title : field === "author" ? f.author : f.state
  return one === undefined ? undefined : one ? [one] : []
}
function isValue(field: Field, own: string[], value: string) {
  if (!value) return !own.length
  if (field === "label") {
    // `area:` stands for issues without an area, and `web` also finds `area:web`.
    if (value.endsWith(":")) return !own.some((l) => l.startsWith(value))
    return own.some((l) => l === value || (!value.includes(":") && l.slice(l.indexOf(":") + 1).trim() === value))
  }
  return own.some((o) => o === value || (field === "repo" && !value.includes("/") && short(o) === value))
}

type Test = (f: Facts, now: number) => boolean | null
function testOf(part: Part): Test {
  if (isGroup(part)) {
    const tests = part.of.filter(filled).map(testOf)
    if (!tests.length) return () => true
    // One answer settles a group: a no for "all", a yes for the others.
    const settles = part.join !== "all"
    const flip = part.join === "none"
    return (f, now) => {
      let unknown = false
      for (const test of tests) {
        const answer = test(f, now)
        if (answer === settles) return settles !== flip
        unknown ||= answer === null
      }
      return unknown ? null : !settles !== flip
    }
  }
  const { field, op, not } = part
  if (op === "over" || op === "under") {
    const span = msOf(part.values[0])
    return (f, now) => {
      const t = field === "created" ? f.created : f.updated
      return t === undefined ? null : now - t > span === (op === "over")
    }
  }
  const values = part.values.map((v) => v.toLowerCase())
  return (f) => {
    const own = valuesIn(f, field)?.map((v) => v.toLowerCase())
    return own ? values.some((v) => (op === "has" ? own.some((o) => o.includes(v)) : isValue(field, own, v))) !== not : null
  }
}

const condsIn = (part: Part): Cond[] => (isGroup(part) ? part.of.flatMap(condsIn) : [part])
// Whether it asks for something, and not only leaves something out.
const asksFor = (part: Part, not = false): boolean => (isGroup(part) ? part.of.some((p) => asksFor(p, not !== (part.join === "none"))) : isTime(part.field) || part.not === not)

type Ready = { group: Group; test: Test; conds: Cond[]; asks: boolean; error: string }
const ready = new Map<string, Ready>()
export function readRule(text: string): Ready {
  const known = ready.get(text)
  if (known) return known
  let found: Ready
  try {
    const group = parse(text)
    found = { group, test: testOf(group), conds: condsIn(group), asks: asksFor(group), error: "" }
  } catch (e) {
    if (!(e instanceof Wrong)) throw e
    found = { group: { join: "all", of: [] }, test: () => true, conds: [], asks: false, error: e.message }
  }
  if (ready.size > 500) ready.clear()
  ready.set(text, found)
  return found
}

// The rules that count in a panel, together with those of the whole board.
export const rulesIn = (rules: Rule[], panel: string) => rules.filter((r) => !r.off && (r.in.includes(WHOLE) || r.in.includes(panel)))
export const asks = (rules: Rule[]) => rules.some((r) => readRule(r.text).asks)
export const hasTime = (rules: Rule[]) => rules.some((r) => readRule(r.text).conds.some((c) => isTime(c.field)))
const byName = (c: Cond) => c.field === "repo" || c.field === "owner"
// By the name of a repo alone they can't be answered.
export const needsIssues = (rules: Rule[]) => rules.some((r) => readRule(r.text).conds.some((c) => !byName(c)))
// What is open is no answer to rules that ask for closed issues.
export const wantsClosed = (rules: Rule[]) =>
  rules.some((r) => {
    const { group } = readRule(r.text)
    return group.join === "all" && group.of.some((c) => !isGroup(c) && c.field === "state" && c.values.every((v) => (v === "closed") !== c.not))
  })
// The stats know the people and titles of what is open, and only of the latest closed issues.
export const isBeyondStats = (rules: Rule[]) => rules.some((r) => readRule(r.text).conds.some((c) => ["author", "assignee", "person", "title"].includes(c.field)))

// Answers the rules that hide something. None: it stays.
export const hiders = (rules: Rule[], now: number) => {
  const tests = rules.map((rule) => ({ rule, test: readRule(rule.text).test }))
  return (f: Facts) => tests.filter(({ test }) => test(f, now) === false).map(({ rule }) => rule.id)
}

export type Hidden<T> = { list: T[]; rules: number }
export function sift<T>(list: T[], rules: Rule[], now: number, facts: (item: T) => Facts): { shown: T[]; hidden: Hidden<T> } {
  if (!rules.length) return { shown: list, hidden: { list: [], rules: 0 } }
  const by = hiders(rules, now)
  const all = new Set<string>()
  const [shown, hidden]: [T[], T[]] = [[], []]
  for (const item of list) {
    const found = by(facts(item))
    for (const id of found) all.add(id)
    ;(found.length ? hidden : shown).push(item)
  }
  return { shown, hidden: { list: hidden, rules: all.size } }
}

type RowLike = { repo: string; labels: string[]; created: number; closed: number | null; updated: number; title: string; by?: string; people?: string[] }
// Times of the stats are minutes.
export const siftRows = <T extends RowLike>(rows: T[], rules: Rule[], now: number): T[] =>
  rules.length
    ? sift(rows, rules, now, (r) => ({ repo: r.repo, labels: r.labels, state: r.closed === null ? "OPEN" : "CLOSED", title: r.title || undefined, author: r.by, assignees: r.people, people: r.by === undefined ? undefined : [r.by, ...(r.people ?? [])], created: r.created * 60_000, updated: r.updated * 60_000 })).shown
    : rows

// The repos with the numbers that the rules leave. `out` are the hidden ones with the rules that hide them, and `emptied` those without an open issue left.
// `found` is what the other filters of the board leave, when only its issues count. With `isClosed` the closed ones are counted in place of the open ones.
export function countRepos(state: State, rules: Rule[], now: number, found: Issue[] | null = null, isClosed = false) {
  const before = { open: 0, opened: 0, closed: 0 }
  for (const r of state.repos) for (const key of ["open", "opened", "closed"] as const) before[key] += r[key]
  const sum = state.total ?? before
  const out = new Map<string, string[]>()
  const emptied = new Map<string, Set<string>>()
  if (!rules.length && !found) return { repos: state.repos, total: sum, out, emptied }
  const by = hiders(rules, now)
  let repos = state.repos.filter((r) => {
    const hidden = by({ repo: r.name })
    if (hidden.length) out.set(r.name, hidden)
    return !hidden.length
  })
  if (found || needsIssues(rules)) {
    // What is asked for is counted one by one. Otherwise the hidden ones go off the numbers of the repo, which also count what is not listed.
    const isAsking = !!found || rules.some((r) => readRule(r.text).asks && readRule(r.text).conds.some((c) => !byName(c)))
    const midnight = new Date(now || Date.now()).setHours(0, 0, 0, 0)
    const isToday = (iso: string | null | undefined) => !!iso && Date.parse(iso) >= midnight
    const counts = new Map(repos.map((r) => [r.name, isAsking ? { open: 0, opened: 0, closed: 0 } : { open: r.open, opened: r.opened, closed: r.closed }]))
    const why = new Map<string, Set<string>>()
    const wanted = isClosed ? "CLOSED" : "OPEN"
    for (const i of found ?? new Map([...state.closed, ...(state.rest ?? []), ...state.updates].map((i) => [keyOf(i), i])).values()) {
      const count = counts.get(i.repo)
      if (!count) continue
      const hidden = by(factsOf(i))
      if (hidden.length && i.state === wanted) why.set(i.repo, new Set([...(why.get(i.repo) ?? []), ...hidden]))
      if (!!hidden.length === isAsking) continue
      const step = isAsking ? 1 : -1
      if (i.state === wanted) count.open += step
      if (isToday(i.createdAt)) count.opened += step
      if (i.state === "CLOSED" && isToday(i.closedAt)) count.closed += step
    }
    repos = repos.map((r) => {
      const c = counts.get(r.name)!
      const next = { ...r, open: Math.max(0, c.open), opened: Math.max(0, c.opened), closed: Math.max(0, c.closed) }
      // Without a match for a search, no rule is the reason.
      if (r.open && !next.open && (!found || why.has(r.name))) emptied.set(r.name, why.get(r.name) ?? new Set())
      return next
    })
  }
  const hasAsked = !!found || asks(rules)
  const after = (key: "open" | "opened" | "closed") => {
    const left = repos.reduce((n, r) => n + r[key], 0)
    return hasAsked ? left : Math.max(0, sum[key] - before[key] + left)
  }
  return { repos, total: { open: after("open"), opened: after("opened"), closed: after("closed") }, out, emptied }
}

// Quick rules: one field, in one place, made with a click. They show as chips.

export type Fact = { field: Field; values: string[] }
export const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((n) => n.toString(16).padStart(2, "0")).join("")
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const has = (list: string[], value: string) => list.some((v) => same(v, value))
const textOf = (c: Cond) => print({ join: "all", of: [c] })
const quickRule = (place: string, c: Cond): Rule => ({ id: newId(), text: textOf(c), in: [place] })
const kindOf = (label: string) => label.slice(0, Math.max(0, label.indexOf(":")))

export function onlyCond(rule: Rule): Cond | null {
  const { group } = readRule(rule.text)
  const [one] = group.of
  return group.of.length === 1 && group.join === "all" && !isGroup(one) ? one : null
}
function quickOf(rule: Rule, place: string, fact: Fact): Cond | null {
  if (rule.name || rule.in.length !== 1 || rule.in[0] !== place) return null
  const c = onlyCond(rule)
  // Labels of one kind widen the choice, other kinds narrow it.
  return c?.op === "is" && c.field === fact.field && (fact.field !== "label" || kindOf(c.values[0]) === kindOf(fact.values[0])) ? c : null
}

// A label such as `priority:high` is a field of its own.
export function factOfLabel(label: string): Fact {
  const at = label.indexOf(":")
  const kind = label.slice(0, Math.max(0, at))
  return isKind(kind) ? { field: kind, values: [label.slice(at + 1)] } : { field: "label", values: [label] }
}

export function hide(rules: Rule[], place: string, fact: Fact): Rule[] {
  let left = fact.values
  const next = rules.flatMap((rule) => {
    const c = quickOf(rule, place, fact)
    if (!c) return [rule]
    if (c.not) {
      if (!c.values.some((v) => has(left, v))) return [rule]
      left = left.filter((v) => !has(c.values, v))
      return [{ ...rule, off: undefined }]
    }
    const keep = c.values.filter((v) => !has(fact.values, v))
    if (keep.length === c.values.length) return [rule]
    if (!keep.length) return []
    // It was one of those that were asked for, so it is enough to ask no longer.
    left = left.filter((v) => !has(c.values, v))
    return [{ ...rule, text: textOf({ ...c, values: keep }) }]
  })
  return left.length ? [...next, quickRule(place, { field: fact.field, op: "is", not: true, values: left })] : next
}
export const showOnly = (rules: Rule[], place: string, fact: Fact): Rule[] => [...rules.filter((rule) => !quickOf(rule, place, fact)), quickRule(place, { field: fact.field, op: "is", not: false, values: fact.values })]

// What is left out of a list with Alt and a click.
export const leftOut = (rules: Rule[], place: string, field: Field) =>
  rules.flatMap((rule) => {
    if (rule.off || rule.name || rule.in.length !== 1 || rule.in[0] !== place) return []
    const c = onlyCond(rule)
    return c?.op === "is" && c.not && c.field === field ? c.values : []
  })
export const labelsLeftOut = (rules: Rule[], place: string) => [...leftOut(rules, place, "label"), ...KINDS.flatMap((kind) => leftOut(rules, place, kind).map((v) => `${kind}:${v}`))]
export function unhide(rules: Rule[], place: string, fact: Fact): Rule[] {
  return rules.flatMap((rule) => {
    const c = quickOf(rule, place, fact)
    if (!c?.not) return [rule]
    const keep = c.values.filter((v) => !has(fact.values, v))
    return keep.length === c.values.length ? [rule] : keep.length ? [{ ...rule, text: textOf({ ...c, values: keep }) }] : []
  })
}

export const toggleOut = (rules: Rule[], place: string, fact: Fact) => (fact.values.every((v) => has(leftOut(rules, place, fact.field), v)) ? unhide(rules, place, fact) : hide(rules, place, fact))

// A label got a new name. Where another repo still has the old one, both count.
export function renameIn(rules: Rule[], from: string, to: string, stays: boolean): Rule[] {
  const [was, is] = [factOfLabel(from), factOfLabel(to)]
  const swap = (part: Part): Part => {
    if (isGroup(part)) return { ...part, of: part.of.map(swap) }
    if (part.op !== "is") return part
    const [old, next] = part.field === "label" ? [from, to] : part.field === was.field && was.field === is.field ? [was.values[0], is.values[0]] : ["", ""]
    return old && has(part.values, old) ? { ...part, values: [...new Set(part.values.flatMap((v) => (same(v, old) ? (stays ? [v, next] : [next]) : [v])))] } : part
  }
  return rules.map((r) => {
    const { group, error } = readRule(r.text)
    const text = error ? r.text : print(swap(group) as Group)
    return text === print(group) ? r : { ...r, text }
  })
}

// A click on a chip: "is" turns into "is not", and back. Two that ask for the same field become one, or nothing would be left.
export function flip(rules: Rule[], rule: Rule): Rule[] {
  const c = onlyCond(rule)
  if (!c) return rules
  const turned = negate(c) as Cond
  const other = turned.op === "is" && !turned.not && rules.find((r) => r.id !== rule.id && !r.off && quickOf(r, rule.in[0], turned)?.not === false)
  if (!other || rule.name || rule.in.length !== 1) return rules.map((r) => (r.id === rule.id ? { ...r, text: textOf(turned) } : r))
  const more = [...onlyCond(other)!.values]
  for (const v of turned.values) if (!has(more, v)) more.push(v)
  return rules.flatMap((r) => (r.id === rule.id ? [] : r.id === other.id ? [{ ...r, text: textOf({ ...turned, values: more }) }] : [r]))
}
// Out of one place. A rule with a name stays on the list for later.
export const takeOut = (rules: Rule[], rule: Rule, place: string) => rules.flatMap((r) => (r.id !== rule.id ? [r] : r.name || r.in.length > 1 ? [{ ...r, in: r.in.filter((p) => p !== place) }] : []))

// Words

export const valueText = (field: Field, value: string) => {
  if (!value) return "none"
  const span = isTime(field) && spanOf(value)
  return span ? `${span.n} ${span.n === 1 ? UNITS[span.unit].slice(0, -1) : UNITS[span.unit]}` : field === "repo" ? short(value) : value
}
export function wordsOf(c: Cond) {
  const values = c.values.map((v) => valueText(c.field, v))
  return `${FIELDS[c.field]} ${opsOf(c.field)[opOf(c)]} ${values.length > 3 ? `${values.slice(0, 2).join(", ")} and ${values.length - 2} more` : values.join(", ")}`
}
export function titleOfRule(rule: Rule) {
  const c = !rule.name && onlyCond(rule)
  return rule.name || (c ? wordsOf(c) : rule.text)
}

// Keeping and sharing

const ID = /^[\w-]{1,40}$/
const PLACE = /^(?:[a-z]{1,20}|repo:[\w.-]{1,100}\/[\w.-]{1,100})$/
// Only what is a rule, in one fixed shape, so that two of them can be compared as text.
export function tidy(list: unknown): Rule[] {
  if (!Array.isArray(list)) return []
  const ids = new Set<string>()
  return list
    .flatMap((r): Rule[] => {
      if (!r || typeof r !== "object" || typeof r.id !== "string" || !ID.test(r.id) || ids.has(r.id) || typeof r.text !== "string" || !r.text || r.text.length > MAX.text) return []
      ids.add(r.id)
      const name = typeof r.name === "string" ? r.name.trim().slice(0, MAX.name).trim() : ""
      const places: string[] = Array.isArray(r.in) ? [...new Set<string>(r.in.filter((p: unknown) => typeof p === "string" && PLACE.test(p)))].slice(0, MAX.places) : []
      return [{ id: r.id, ...(name && { name }), text: r.text, in: places, ...(r.off === true && { off: true }) }]
    })
    .slice(0, MAX.rules)
}
export const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Two devices changed the rules since `base`. What one of them changed wins over what the other left alone.
export function merge(base: Rule[], mine: Rule[], theirs: Rule[]): Rule[] {
  const byId = (list: Rule[]) => new Map(list.map((r) => [r.id, r]))
  const [was, own, other] = [byId(base), byId(mine), byId(theirs)]
  const kept = theirs.flatMap((r) => {
    const here = own.get(r.id)
    // Removed here. It comes back only when it was changed there.
    if (!here) return was.has(r.id) && isSame(was.get(r.id), r) ? [] : [r]
    return [isSame(here, was.get(r.id)) ? r : here]
  })
  const added = mine.filter((r) => !other.has(r.id) && !(was.has(r.id) && isSame(was.get(r.id), r)))
  return [...kept, ...added].slice(0, MAX.rules)
}

// The part after # never reaches a server.
export const hashOf = ({ name, text }: { name?: string; text: string }) => `#${new URLSearchParams({ rule: text, ...(name && { name }) })}`
export function readHash(hash: string): { name: string; text: string } | null {
  if (!hash.startsWith("#rule=")) return null
  const query = new URLSearchParams(hash.slice(1))
  return { text: (query.get("rule") ?? "").slice(0, MAX.text + 1), name: (query.get("name") ?? "").trim().slice(0, MAX.name) }
}

// The private repos that a shared text gives away: by their name, by a part of it, or as the only ones of an owner.
// A full name that is not known here may be private too.
export function privateIn({ name = "", text }: { name?: string; text: string }, repos: Pick<Repo, "name" | "isPrivate">[]) {
  const found = new Set<string>()
  const secret = repos.filter((r) => r.isPrivate)
  const open = repos.filter((r) => !r.isPrivate)
  const words = (s: string) => ` ${s.toLowerCase().replace(/[^\w.-]+/g, " ")} `
  const all = words(`${name} ${readRule(text).conds.flatMap((c) => c.values).join(" ")}`)
  for (const r of secret) if (all.includes(words(short(r.name)))) found.add(r.name)
  for (const c of readRule(text).conds) {
    if (c.field !== "repo" && c.field !== "owner") continue
    for (const v of c.values) {
      const fits = (r: { name: string }) => {
        const own = (c.field === "repo" ? r.name : ownerOf(r.name)).toLowerCase()
        return c.op === "has" ? own.includes(v.toLowerCase()) : own === v.toLowerCase() || (c.field === "repo" && same(short(r.name), v))
      }
      if (open.some(fits)) continue
      const named = secret.filter(fits)
      if (named.length) for (const r of named) found.add(r.name)
      else if (c.op === "is") found.add(v)
    }
  }
  return [...found]
}
