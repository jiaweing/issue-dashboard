import { type Issue, keyOf, type State, type Tag } from "@/lib/issues"

// All numbers of the stats page. Times are minutes since 1970, as in the text from the server.
export const PERIODS = { "1": "Today", "7": "7 days", "14": "2 weeks", "28": "4 weeks", "91": "13 weeks", "364": "52 weeks" }
export const STUCK = { "3": "3 days", "7": "7 days", "14": "2 weeks", "30": "30 days", "60": "60 days" }
export const STUCK_BY = { quiet: "No activity", age: "Still open" }
export const CLOSES = { all: "All", done: "Only completed" }
export const BARS = { auto: "Auto", day: "Days", week: "Weeks", month: "4 weeks" }
export const BY = { repo: "Repo", type: "Type", priority: "Priority", area: "Area", status: "Status" }

export type Sort<T extends string> = { by: T; down: boolean }
export type GroupSort = "name" | "open" | "opened" | "closed" | "change" | "rate" | "median" | "stuck"
export type RowSort = "title" | "updated" | "created" | "comments"
export const CHOICES = {
  period: "7" as keyof typeof PERIODS,
  stuck: "7" as keyof typeof STUCK,
  stuckBy: "quiet" as keyof typeof STUCK_BY,
  closes: "all" as keyof typeof CLOSES,
  bars: "auto" as keyof typeof BARS,
  labels: [] as string[],
  by: "repo" as keyof typeof BY,
  groups: { by: "closed", down: true } as Sort<GroupSort>,
  rows: { by: "updated", down: true } as Sort<RowSort>,
  all: false,
  tables: false,
}
export type Choices = typeof CHOICES
// What the reset button brings back.
export const FILTERS = ["stuck", "stuckBy", "closes", "bars", "labels"] as const

export function loadChoices(): Choices {
  let saved: Partial<Choices> = {}
  try {
    saved = JSON.parse(localStorage.getItem("issues-stats") ?? "null") ?? {}
  } catch {
    // Nothing useful was saved.
  }
  const c = { ...CHOICES, ...saved }
  const lists = { period: PERIODS, stuck: STUCK, stuckBy: STUCK_BY, closes: CLOSES, bars: BARS, by: BY }
  for (const [key, list] of Object.entries(lists)) if (!(c[key as keyof typeof lists] in list)) Object.assign(c, { [key]: CHOICES[key as keyof typeof lists] })
  if (!Array.isArray(c.labels)) c.labels = []
  return c
}

// The text from the server, kept short there. See history.mjs.
export type Past = {
  labels: string[]
  people?: string[]
  repos: { name: string; isPrivate: boolean; open: [number, number, number[], number, number, string, number?, number[]?][]; closed: [number, number, number[], number, (0 | 1)?, string?, number?, number[]?][] }[]
}
export type Row = { repo: string; number: number; created: number; closed: number | null; dropped: boolean; updated: number; comments: number; title: string; labels: string[]; by?: string; people?: string[] }

// Of a closed issue the title and the people are known while it is recent.
export function rowsOf(past: Past): Row[] {
  const names = past.people ?? []
  const who = (by?: number, people?: number[]) => (by === undefined ? {} : { by: names[by], people: (people ?? []).map((n) => names[n]) })
  return past.repos.flatMap(({ name: repo, open, closed }) => [
    ...open.map(([number, created, labels, updated, comments, title, by, people]): Row => ({ repo, number, created, closed: null, dropped: false, updated, comments, title, labels: labels.map((l) => past.labels[l]), ...who(by, people) })),
    ...closed.map(([number, created, labels, end, dropped, title = "", by, people]): Row => ({ repo, number, created, closed: end, dropped: !!dropped, updated: end, comments: 0, title, labels: labels.map((l) => past.labels[l]), ...who(by, people) })),
  ])
}

export const isoOf = (minutes: number) => new Date(minutes * 60_000).toISOString()
export const issueOf = (r: Row, tagOf = (name: string): Tag => ({ name, color: "888888" })): Issue => ({
  repo: r.repo,
  number: r.number,
  title: r.title,
  url: `https://github.com/${r.repo}/issues/${r.number}`,
  state: r.closed === null ? "OPEN" : "CLOSED",
  what: r.closed !== null ? "closed" : r.updated === r.created ? "opened" : "updated",
  createdAt: isoOf(r.created),
  updatedAt: isoOf(r.updated),
  closedAt: r.closed === null ? null : isoOf(r.closed),
  by: r.by,
  people: r.people,
  labels: r.labels.map(tagOf),
  comments: r.comments,
})

// The lists hold the newest issues of each repo. The stats know the other open ones, for a panel that looks further back.
// With `closes` also the recent closed ones, so that a filter finds everything that was closed today.
export function withRest(state: State, rows: Row[] | null, closes = false): State {
  if (!rows) return state
  const listed = [...state.updates, ...state.closed]
  const has = new Set(listed.map(keyOf))
  const repos = new Set(state.repos.map((r) => r.name))
  const tags = new Map(listed.flatMap((i) => i.labels ?? []).map((l) => [l.name, l]))
  const tagOf = (name: string) => tags.get(name) ?? { name, color: "888888" }
  const more = rows.filter((r) => (r.closed === null || (closes && r.title)) && repos.has(r.repo) && !has.has(keyOf(r))).map((r) => issueOf(r, tagOf))
  const late = more.filter((i) => i.state === "CLOSED")
  return { ...state, rest: more.filter((i) => i.state === "OPEN"), closed: late.length ? [...state.closed, ...late].sort(byClose) : state.closed }
}
export const byClose = (a: Issue, b: Issue) => (b.closedAt ?? "").localeCompare(a.closedAt ?? "")

const DAY = 1440
const kindOf = (label: string) => (label.includes(":") ? label.slice(0, label.indexOf(":")) : "")

// Labels of one kind widen the choice (bug or feature), other kinds narrow it (and high). `type:` means no type at all.
export function labelTest(picked: string[]) {
  const wanted = new Map<string, string[]>()
  for (const label of picked) wanted.set(kindOf(label), [...(wanted.get(kindOf(label)) ?? []), label])
  return (own: string[], except?: string) => [...wanted].every(([kind, labels]) => kind === except || labels.some((l) => (kind && l === `${kind}:` ? !own.some((x) => kindOf(x) === kind) : own.includes(l))))
}
const asDate = (t: number) => new Date(t * 60_000)
const midnight = (t: number, days = 0) => {
  const d = asDate(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime() / 60_000
}
// The same time of day, some days later. A day is not always 24 hours long.
const shift = (t: number, days: number) => {
  const d = asDate(t)
  return d.setDate(d.getDate() + days) / 60_000
}
// How many of the sorted times are before `t`.
function before(times: number[], t: number) {
  let [low, high] = [0, times.length]
  while (low < high) {
    const mid = (low + high) >> 1
    if (times[mid] < t) low = mid + 1
    else high = mid
  }
  return low
}
function middle(list: number[]) {
  if (!list.length) return null
  const sorted = [...list].sort((a, b) => a - b)
  const half = sorted.length >> 1
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}
export const length = (minutes: number) => {
  const round = (n: number) => (n < 10 ? Math.round(n * 10) / 10 : Math.round(n))
  return minutes < 60 ? `${Math.round(minutes)}m` : minutes < 2 * DAY ? `${round(minutes / 60)}h` : `${round(minutes / DAY)}d`
}

const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat(undefined, options)
  return (t: number) => f.format(asDate(t))
}
export const hourOf = format({ hour: "2-digit", minute: "2-digit", hour12: false })
export const weekday = format({ weekday: "short" })
export const dayOf = format({ day: "numeric", month: "short" })
const fullDay = format({ weekday: "short", day: "numeric", month: "short" })
export const momentOf = (t: number) => `${fullDay(t)}, ${hourOf(t)}`

// The bar widths that fit a period. The first one is the automatic choice.
export const barsFor = (period: keyof typeof PERIODS): (keyof typeof BARS)[] => (({ "14": ["day", "week"], "28": ["day", "week"], "364": ["month", "week"] }) as Record<string, (keyof typeof BARS)[]>)[period] ?? []

const AGES: [number, string][] = [[1, "<1d"], [3, "1-3d"], [7, "3-7d"], [14, "1-2w"], [28, "2-4w"], [91, "1-3mo"], [Infinity, "3mo+"]]
const SPEEDS: [number, string][] = [[1 / 24, "<1h"], [0.25, "1-6h"], [1, "6-24h"], [3, "1-3d"], [7, "3-7d"], [28, "1-4w"], [Infinity, "4w+"]]
// What the page is searched for.
export const isFound = (r: Row, q: string) => `${r.repo} #${r.number} ${r.title} ${r.by ?? ""} ${r.labels.join(" ")}`.toLowerCase().includes(q.trim().toLowerCase())
// The numbers at the top of the page, for what its filters leave.
export function totalsOf(rows: Row[], repos: string[], labels: string[], q: string, now: number) {
  const hasLabels = labelTest(labels)
  const today = midnight(now)
  const sum = { open: 0, opened: 0, closed: 0 }
  for (const r of rows) {
    if ((repos.length && !repos.includes(r.repo)) || !hasLabels(r.labels) || !isFound(r, q)) continue
    if (r.closed === null) sum.open++
    else if (r.closed >= today) sum.closed++
    if (r.created >= today) sum.opened++
  }
  return sum
}

const binOf = (bins: [number, string][], minutes: number) => bins.findIndex(([days]) => minutes < days * DAY)

export type Group = { key: string; name: string; open: number; opened: number; closed: number; was: number; change: number | null; rate: number | null; median: number | null; stuck: number }

export function statsOf(rows: Row[], repos: string[], c: Choices, now: number) {
  const days = Number(c.period)
  const tomorrow = midnight(now, 1)
  const start = midnight(now, 1 - days)
  const [wasStart, wasEnd] = [shift(start, -days), shift(now, -days)]
  const limit = Number(c.stuck) * DAY
  const isStuck = (r: Row) => now - (c.stuckBy === "age" ? r.created : r.updated) >= limit

  const hasLabels = labelTest(c.labels)
  const inRepos = new Set(repos)
  const match = (r: Row, except?: string) => (except === "repo" || !repos.length || inRepos.has(r.repo)) && hasLabels(r.labels, except)

  const counts = (r: Row) => r.closed !== null && (c.closes === "all" || !r.dropped)
  const within = (t: number | null, from: number, to: number) => t !== null && t >= from && t <= to

  const kept = rows.filter((r) => match(r))
  const opens = kept.map((r) => r.created).sort((a, b) => a - b)
  const ends = kept.flatMap((r) => r.closed ?? []).sort((a, b) => a - b)
  const counted = kept.filter(counts)
  const closes = counted.map((r) => r.closed!).sort((a, b) => a - b)
  const openAt = (t: number) => before(opens, t) - before(ends, t)
  const between = (times: number[], from: number, to: number) => before(times, to) - before(times, from)

  const openNow = kept.filter((r) => r.closed === null)
  const stuck = openNow.filter(isStuck)
  const tookOf = (from: number, to: number) => middle(counted.filter((r) => within(r.closed, from, to)).map((r) => r.closed! - r.created))
  const rate = (closed: number, opened: number) => (opened ? closed / opened : null)
  const now1 = now + 1
  const figures = (from: number, to: number) => {
    const [opened, closed] = [between(opens, from, to + 1), between(closes, from, to + 1)]
    return { opened, closed, rate: rate(closed, opened), median: tookOf(from, to) }
  }
  const tiles = { ...figures(start, now), open: openNow.length, stuck: stuck.length, was: { ...figures(wasStart, wasEnd), open: openAt(start) } }

  // Bars
  const width = barsFor(c.period).includes(c.bars) ? c.bars : (barsFor(c.period)[0] ?? (days === 1 ? "hour" : days > 28 ? "week" : "day"))
  const step = { hour: 0, auto: 1, day: 1, week: 7, month: 28 }[width]
  const edges = step ? Array.from({ length: days / step + 1 }, (_, i) => midnight(now, 1 - days + i * step)) : Array.from({ length: 25 }, (_, i) => start + ((tomorrow - start) / 24) * i)
  const flow = edges.slice(0, -1).map((from, i) => {
    const to = edges[i + 1]
    const last = midnight(to, -1)
    return {
      name: !step ? hourOf(from) : days === 7 ? weekday(from) : dayOf(from),
      title: !step ? `${hourOf(from)} to ${hourOf(to)}` : step === 1 ? fullDay(from) : `${dayOf(from)} to ${dayOf(last)}`,
      opened: between(opens, from, to),
      closed: between(closes, from, to),
    }
  })

  // Lines: a point every hour, quarter day or day, and one for this minute.
  const every = days <= 7 ? 60 : days <= 28 ? 360 : DAY
  const times = [...new Set([...Array.from({ length: Math.ceil((tomorrow - start) / every) }, (_, i) => start + i * every), now, tomorrow])].sort((a, b) => a - b)
  const lines = times.map((t) => ({
    t,
    title: t === tomorrow ? `End of ${fullDay(now)}` : momentOf(t),
    now: t > now ? null : between(closes, start, t === now ? now1 : t),
    was: between(closes, wasStart, shift(t, -days)),
    open: t > now ? null : t === now ? openNow.length : openAt(t),
  }))
  const marks = days === 1 ? [0, 6, 12, 18].map((h) => start + h * 60) : Array.from({ length: days <= 7 ? days : 4 }, (_, i) => midnight(now, 1 - days + (days <= 7 ? i : Math.round((i * days) / 4))))

  const ages = AGES.map(([, name]) => ({ name, moving: 0, stuck: 0 }))
  for (const r of openNow) ages[binOf(AGES, now - r.created)][isStuck(r) ? "stuck" : "moving"]++
  const speeds = SPEEDS.map(([, name]) => ({ name, now: 0 }))
  for (const r of counted) if (within(r.closed, start, now)) speeds[binOf(SPEEDS, r.closed! - r.created)].now++

  // The table shows the others next to a picked one, so its own filter does not count here.
  const groups = new Map<string, Group & { took: number[] }>()
  for (const r of rows) {
    if (!match(r, c.by)) continue
    const own = c.by === "repo" ? [r.repo] : r.labels.filter((l) => kindOf(l) === c.by)
    for (const key of own.length ? own : [`${c.by}:`]) {
      let g = groups.get(key)
      if (!g) groups.set(key, (g = { key, name: c.by === "repo" ? key.slice(key.indexOf("/") + 1) : key.slice(c.by.length + 1) || `No ${c.by}`, open: 0, opened: 0, closed: 0, was: 0, change: null, rate: null, median: null, stuck: 0, took: [] }))
      if (r.closed === null) {
        g.open++
        if (isStuck(r)) g.stuck++
      }
      if (within(r.created, start, now)) g.opened++
      if (!counts(r)) continue
      if (within(r.closed, start, now)) {
        g.closed++
        g.took.push(r.closed! - r.created)
      }
      if (within(r.closed, wasStart, wasEnd)) g.was++
    }
  }
  const table = [...groups.values()]
    .filter((g) => g.open || g.opened || g.closed || g.was)
    .map(({ took, ...g }): Group => ({ ...g, change: g.was ? g.closed / g.was - 1 : null, rate: rate(g.closed, g.opened), median: middle(took) }))

  return { start, tiles, flow, lines, marks, end: tomorrow, ages, speeds, groups: table, open: openNow, stuck }
}
export type Stats = ReturnType<typeof statsOf>

// Labels of the picked repos, the kinds first, the most used ones on top.
export function labelsIn(rows: { repo: string; labels: string[] }[], repos: string[]) {
  const many = new Map<string, number>()
  for (const r of rows) if (!repos.length || repos.includes(r.repo)) for (const l of r.labels) many.set(l, (many.get(l) ?? 0) + 1)
  const order = ["type", "priority", "area", "status", "effort"]
  const rank = (l: string) => (kindOf(l) ? (order.indexOf(kindOf(l)) + 1 || 6) : 7)
  return [...many].sort(([a, n], [b, m]) => rank(a) - rank(b) || m - n || a.localeCompare(b))
}

export function sorted<T>(list: T[], value: (item: T) => string | number | null, down: boolean) {
  return [...list].sort((a, b) => {
    const [x, y] = [value(a), value(b)]
    // What has no value stays at the end, either way.
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    return (typeof x === "string" ? x.localeCompare(y as string) : x - (y as number)) * (down ? -1 : 1)
  })
}
