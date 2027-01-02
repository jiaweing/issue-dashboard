import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon, CheckIcon } from "lucide-react"
import { type ComponentProps, type ReactNode, useMemo, useState } from "react"
import { Bar, BarChart, BarStack, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"
import { Skeleton } from "skullet/react"
import { toggled } from "@/board"
import { Button } from "@/components/ui/button"
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ago, type Issue, isPlainClick, pathOf, sameIssue, short, type Target } from "@/lib/issues"
import { BY, type Choices, CHOICES, dayOf, type GroupSort, hourOf, length, PERIODS, type Row, type RowSort, type Sort, sorted, type Stats, statsOf, STUCK, weekday } from "@/lib/stats"
import { cn } from "@/lib/utils"
import { useWide } from "@/lib/view"
import { Periods } from "@/stats-filters"

const MORE = 10
const count = (n: number) => n.toLocaleString()
const percent = (n: number) => `${Math.round(n * 100)}%`
const compact = new Intl.NumberFormat("en", { notation: "compact" }).format
const isoOf = (minutes: number) => new Date(minutes * 60_000).toISOString()

const issueOf = (r: Row): Issue => ({
  repo: r.repo,
  number: r.number,
  title: r.title,
  url: `https://github.com/${r.repo}/issues/${r.number}`,
  state: "OPEN",
  what: "updated",
  updatedAt: isoOf(r.updated),
  closedAt: null,
  comments: r.comments,
})

// Only for the shape of the page while the real numbers are on their way.
function sampleOf(now: number) {
  const rows = Array.from({ length: 240 }, (_, i): Row => {
    const created = now - 300 * i - 200
    const end = created + 60 * (((i * 7) % 40) + 1)
    const closed = i % 3 && end < now ? end : null
    return { repo: `owner/repository-${i % 10}`, number: 1000 + i, created, closed, dropped: false, updated: closed ?? created, comments: 2, title: "A short line that says what the issue is about", labels: [] }
  })
  return statsOf(rows, [], CHOICES, now)
}

type Props = {
  rows: Row[] | null
  // Why there are no rows, when it is not just the loading.
  why: string
  choices: Choices
  set: (change: Partial<Choices>) => void
  repos: string[]
  onRepos: (repos: string[]) => void
  q: string
  target: Target | null
  onIssue: (issue: Issue, list: Issue[]) => void
  // Half minutes since 1970.
  now: number
}

export default function StatsPage({ rows, why, now, ...rest }: Props) {
  const { choices, set, repos } = rest
  const wide = useWide()
  const minute = Math.floor(now / 2)
  const stats = useMemo(() => rows && statsOf(rows, repos, choices, minute), [rows, repos, choices, minute])
  const [sample] = useState(() => sampleOf(minute))
  return (
    <div className="@container space-y-3 max-lg:px-2">
      {!wide && <Periods choices={choices} set={set} />}
      {!stats && why ? (
        <p className="px-3 py-8 text-center text-sm text-muted-foreground">{why}</p>
      ) : (
        <Skeleton data={stats} sample={sample} label="Loading stats">
          {(s) => <Body s={s} minute={minute} {...rest} />}
        </Skeleton>
      )}
    </div>
  )
}

const LOOK = {
  opened: { label: "Opened", color: "var(--chart-open)" },
  closed: { label: "Closed", color: "var(--chart-closed)" },
  open: { label: "Open", color: "var(--chart-blue)" },
  moving: { label: "Moving", color: "var(--chart-blue)" },
  stuck: { label: "Stuck", color: "var(--chart-orange)" },
  speed: { label: "Closed", color: "var(--chart-closed)" },
} satisfies ChartConfig

const axis = { tickLine: false, axisLine: false, tickMargin: 8 }
const plain = { isAnimationActive: false }
const bar = { ...plain, maxBarSize: 24 }
const line = { ...plain, type: "linear", dot: false, strokeWidth: 2, activeDot: { r: 4, stroke: "var(--chart-card)", strokeWidth: 2 } } as const
const amounts = <YAxis {...axis} tickMargin={4} width={36} allowDecimals={false} tickFormatter={compact} />
const grid = <CartesianGrid vertical={false} />
const tip = (titled = true) => <ChartTooltip isAnimationActive={false} content={<ChartTooltipContent labelFormatter={titled ? (_, items) => items[0]?.payload.title ?? items[0]?.payload.name : undefined} />} />
const margin = { top: 4, right: 4, bottom: 0, left: 0 }

function Body({ s, minute, choices, set, repos, onRepos, q, target, onIssue }: Omit<Props, "rows" | "why" | "now"> & { s: Stats; minute: number }) {
  const { tiles, flow, lines } = s
  const { was } = tiles
  const { period, tables } = choices
  const before = period === "1" ? "Yesterday" : `${PERIODS[period]} before`
  const compared = period === "1" ? "Compared with yesterday at this time" : `Compared with the ${PERIODS[period]} before`
  const look = { now: { label: period === "1" ? "Today" : `Last ${PERIODS[period]}`, color: "var(--chart-closed)" }, was: { label: before, color: "var(--chart-before)" } } satisfies ChartConfig
  const stuckText = `${choices.stuckBy === "age" ? "Open" : "No activity"} for ${STUCK[choices.stuck]} or more`
  const time = {
    ...axis,
    type: "number",
    dataKey: "t",
    domain: [s.start, s.end],
    ticks: s.marks,
    interval: "preserveStart",
    minTickGap: 4,
    tickFormatter: period === "1" ? hourOf : period === "7" ? weekday : dayOf,
  } as const
  const past = lines.filter((p) => p.open !== null).reverse()

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-3 @5xl:grid-cols-6">
        <Tile name="Closed" value={count(tiles.closed)} tip={compared}>
          <Before now={tiles.closed} was={was.closed} text={count} by={share} good="up" />
        </Tile>
        <Tile name="Opened" value={count(tiles.opened)} tip={compared}>
          <Before now={tiles.opened} was={was.opened} text={count} by={share} good="down" />
        </Tile>
        <Tile name="Closing rate" value={tiles.rate === null ? "–" : percent(tiles.rate)} tip={`Closed for every 100 opened\n${compared}`}>
          <Before now={tiles.rate} was={was.rate} text={percent} by={points} good="up" />
        </Tile>
        <Tile name="Median time to close" value={tiles.median === null ? "–" : length(tiles.median)} tip={`Half of the closed issues took less\n${compared}`}>
          <Before now={tiles.median} was={was.median} text={length} by={(now, was) => length(Math.abs(now - was))} good="down" />
        </Tile>
        <Tile name="Open now" value={count(tiles.open)} tip="Compared with the start of the period">
          <Before now={tiles.open} was={was.open} text={count} by={share} good="down" />
        </Tile>
        <Tile name="Stuck" value={count(tiles.stuck)} tip={stuckText}>
          <span>{percent(tiles.open ? tiles.stuck / tiles.open : 0)} of open</span>
        </Tile>
      </div>

      <div className="grid gap-3 @2xl:grid-cols-2 @5xl:grid-cols-3">
        <Plot title="Opened and closed" look={{ opened: LOOK.opened, closed: LOOK.closed }} className="@2xl:col-span-2" empty={!flow.some((b) => b.opened || b.closed)} tables={tables} head={["", "Opened", "Closed"]} rows={flow.map((b) => [b.title, b.opened, b.closed]).reverse()}>
          <BarChart data={flow} margin={margin} barGap={2}>
            {grid}
            <XAxis {...axis} dataKey="name" minTickGap={12} />
            {amounts}
            {tip()}
            <Bar dataKey="opened" fill="var(--color-opened)" radius={[4, 4, 0, 0]} {...bar} />
            <Bar dataKey="closed" fill="var(--color-closed)" radius={[4, 4, 0, 0]} {...bar} />
          </BarChart>
        </Plot>
        <Plot title="Closed so far" look={look} tables={tables} head={["", look.now.label, before]} rows={past.map((p) => [p.title, p.now ?? 0, p.was])}>
          <LineChart data={lines} margin={margin}>
            {grid}
            <XAxis {...time} />
            {amounts}
            {tip()}
            <Line dataKey="was" stroke="var(--color-was)" {...line} />
            <Line dataKey="now" stroke="var(--color-now)" {...line} />
          </LineChart>
        </Plot>
        <Plot title="Open issues" look={{ open: LOOK.open }} tables={tables} head={["", "Open"]} rows={past.map((p) => [p.title, p.open ?? 0])}>
          <LineChart data={lines} margin={margin}>
            {grid}
            <XAxis {...time} />
            <YAxis {...axis} tickMargin={4} width={36} allowDecimals={false} tickFormatter={compact} domain={["auto", "auto"]} />
            {tip()}
            <Line dataKey="open" stroke="var(--color-open)" {...line} />
          </LineChart>
        </Plot>
        <Plot title="Age of open issues" look={{ moving: LOOK.moving, stuck: LOOK.stuck }} empty={!tiles.open} tables={tables} head={["Age", "Moving", "Stuck"]} rows={s.ages.map((a) => [a.name, a.moving, a.stuck])}>
          <BarChart data={s.ages} margin={margin}>
            {grid}
            <XAxis {...axis} dataKey="name" interval={0} />
            {amounts}
            {tip()}
            <BarStack radius={[4, 4, 0, 0]}>
              <Bar dataKey="moving" fill="var(--color-moving)" stroke="var(--chart-card)" strokeWidth={2} {...bar} />
              <Bar dataKey="stuck" fill="var(--color-stuck)" stroke="var(--chart-card)" strokeWidth={2} {...bar} />
            </BarStack>
          </BarChart>
        </Plot>
        <Plot title="Time to close" look={{ now: LOOK.speed }} empty={!tiles.closed} tables={tables} head={["Time", "Closed"]} rows={s.speeds.map((a) => [a.name, a.now])}>
          <BarChart data={s.speeds} margin={margin}>
            {grid}
            <XAxis {...axis} dataKey="name" interval={0} />
            {amounts}
            {tip()}
            <Bar dataKey="now" fill="var(--color-now)" radius={[4, 4, 0, 0]} {...bar} />
          </BarChart>
        </Plot>
      </div>

      <div className="grid items-start gap-3 @5xl:grid-cols-[3fr_2fr]">
        <Groups s={s} choices={choices} set={set} repos={repos} onRepos={onRepos} q={q} compared={compared} stuckText={stuckText} />
        <Issues s={s} choices={choices} set={set} q={q} target={target} onIssue={onIssue} minute={minute} />
      </div>
    </div>
  )
}

function Tile({ name, value, tip, children }: { name: string; value: string; tip: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl bg-chart-card p-4" data-tip={tip}>
      <p className="truncate text-xs text-muted-foreground">{name}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground tabular-nums">{children}</p>
    </div>
  )
}

const share = (now: number, was: number) => was > 0 && percent(Math.abs(now / was - 1))
const points = (now: number, was: number) => `${Math.abs(Math.round(now * 100) - Math.round(was * 100))} pts`
const toneOf = (better: boolean) => (better ? "text-better" : "text-worse")

// More is not always better: `good` is the way that gets the green.
type BeforeProps = { now: number | null; was: number | null; text: (n: number) => string; by: (now: number, was: number) => string | false; good: "up" | "down" }
function Before({ now, was, text, by, good }: BeforeProps) {
  if (was === null || now === null) return <span>{was === null ? "Nothing before" : `from ${text(was)}`}</span>
  const same = text(now) === text(was)
  const up = now > was
  const better = up === (good === "up")
  const Icon = same ? ArrowRightIcon : up ? ArrowUpIcon : ArrowDownIcon
  return (
    <>
      <Icon aria-label={same ? "Same" : `${better ? "Better" : "Worse"}, ${up ? "up" : "down"}`} className={cn("size-3 shrink-0", !same && toneOf(better))} />
      {!same && <span className={cn("shrink-0 font-medium", toneOf(better))}>{by(now, was)}</span>}
      <span className="truncate">from {text(was)}</span>
    </>
  )
}

type PlotProps = {
  title: string
  look: Record<string, { label: string; color: string }>
  className?: string
  empty?: boolean
  tables: boolean
  head: string[]
  rows: (string | number)[][]
  children: ComponentProps<typeof ChartContainer>["children"]
}
// One chart, or its numbers as a table.
function Plot({ title, look, className, empty, tables, head, rows, children }: PlotProps) {
  const series = Object.entries(look)
  return (
    <section aria-label={title} className={cn("min-w-0 rounded-xl bg-chart-card p-4", className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-medium">{title}</h2>
        {series.length > 1 && !tables && (
          <ul className="flex gap-3 text-xs text-muted-foreground">
            {series.map(([key, { label, color }]) => (
              <li key={key} className="flex items-center gap-1.5">
                <span aria-hidden className="size-2 rounded-[2px]" style={{ backgroundColor: color }} />
                {label}
              </li>
            ))}
          </ul>
        )}
      </div>
      {empty ? (
        <p className="flex h-52 items-center justify-center text-sm text-muted-foreground">Nothing in this period.</p>
      ) : tables ? (
        <div className="h-52 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-chart-card text-xs text-muted-foreground">
              <tr>
                {head.map((text, i) => (
                  <th key={i} scope="col" className={cn("pb-2 font-normal", i ? "pl-3 text-right" : "text-left")}>
                    {text || <span className="sr-only">When</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((cells) => (
                <tr key={cells[0]}>
                  {cells.map((cell, i) => (
                    <td key={i} className={cn("py-1", i && "pl-3 text-right tabular-nums")}>
                      {typeof cell === "number" ? count(cell) : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div skullet-block="" className="rounded-lg">
          <ChartContainer config={look} className="h-52 w-full">
            {children}
          </ChartContainer>
        </div>
      )}
    </section>
  )
}

const sticky = "sticky left-0 z-10 bg-chart-card"

// Numbers start with the most, the column of names with A.
type HeadsProps<T extends string> = { columns: [T, string, string?][]; sort: Sort<T>; onSort: (sort: Sort<T>) => void; name: T }
function Heads<T extends string>({ columns, sort, onSort, name }: HeadsProps<T>) {
  return (
    <thead className="text-xs text-muted-foreground">
      <tr>
        {columns.map(([id, text, tip], i) => {
          const on = sort.by === id
          const Icon = sort.down ? ArrowDownIcon : ArrowUpIcon
          return (
            <th key={id} scope="col" aria-sort={on ? (sort.down ? "descending" : "ascending") : undefined} className={cn("p-0 font-normal", i ? "text-right" : cn("text-left", sticky))}>
              <button
                type="button"
                data-tip={tip}
                className={cn("inline-flex h-9 cursor-pointer items-center gap-1 rounded-md px-2 whitespace-nowrap outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:h-11", on && "text-foreground")}
                onClick={() => onSort({ by: id, down: on ? !sort.down : id !== name })}
              >
                {on && i > 0 && <Icon className="size-3" />}
                {text}
                {on && i === 0 && <Icon className="size-3" />}
              </button>
            </th>
          )
        })}
      </tr>
    </thead>
  )
}

const More = ({ onClick }: { onClick: () => void }) => (
  <Button variant="ghost" className="mt-1 h-11 w-full text-muted-foreground" onClick={onClick}>
    Show more
  </Button>
)
const Nothing = () => <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches the filters.</p>
const words = (q: string) => q.trim().toLowerCase()

type GroupsProps = Pick<Props, "choices" | "set" | "repos" | "onRepos" | "q"> & { s: Stats; compared: string; stuckText: string }
function Groups({ s, choices, set, repos, onRepos, q, compared, stuckText }: GroupsProps) {
  const [shown, setShown] = useState(MORE)
  const { by, groups: sort, labels } = choices
  const picked = by === "repo" ? repos : labels
  const all = sorted(
    sorted(s.groups, (g) => g.name, false).filter((g) => g.key.toLowerCase().includes(words(q))),
    (g) => g[sort.by],
    sort.down,
  )
  const columns: [GroupSort, string, string?][] = [
    ["name", BY[by]],
    ["closed", "Closed"],
    ["change", "Change", `Closed\n${compared}`],
    ["opened", "Opened"],
    ["rate", "Rate", "Closed for every 100 opened"],
    ["median", "Median", "Median time to close"],
    ["open", "Open"],
    ["stuck", "Stuck", stuckText],
  ]
  const cell = "px-2 text-right tabular-nums"
  return (
    <section aria-label="Breakdown" className="min-w-0 rounded-xl bg-chart-card p-2">
      <ToggleGroup type="single" aria-label="Group by" className="max-md:h-11 max-md:w-full" value={by} onValueChange={(next) => next && set({ by: next as Choices["by"] })}>
        {Object.entries(BY).map(([id, text]) => (
          <ToggleGroupItem key={id} value={id} className="max-md:min-w-0 max-md:flex-1 max-md:px-1">
            {text}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {all.length ? (
        <div className="mt-1 overflow-x-auto">
          <table className="w-full text-sm">
            <Heads columns={columns} sort={sort} onSort={(groups) => set({ groups })} name="name" />
            <tbody>
              {all.slice(0, shown).map((g) => {
                const on = picked.includes(g.key)
                const next = toggled(picked, g.key)
                const change = Math.round((g.change ?? 0) * 100)
                return (
                  <tr key={g.key} className="group/row h-9 cursor-pointer hover:bg-muted max-md:h-11" onClick={() => (by === "repo" ? onRepos(next) : set({ labels: next }))}>
                    <td className={cn("max-w-44 rounded-l-md px-2 group-hover/row:bg-muted @2xl:max-w-64", sticky)}>
                      <button type="button" aria-pressed={on} className={cn("flex max-w-full cursor-pointer items-center gap-1.5 rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50", on && "font-medium")}>
                        {on && <CheckIcon className="size-3.5 shrink-0" />}
                        <span className="truncate">{g.name}</span>
                      </button>
                    </td>
                    <td className={cell}>{count(g.closed)}</td>
                    <td className={cn(cell, change ? toneOf(change > 0) : "text-muted-foreground")}>{g.change === null ? "–" : `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)}%`}</td>
                    <td className={cell}>{count(g.opened)}</td>
                    <td className={cell}>{g.rate === null ? "–" : percent(g.rate)}</td>
                    <td className={cell}>{g.median === null ? "–" : length(g.median)}</td>
                    <td className={cell}>{count(g.open)}</td>
                    <td className={cn(cell, "rounded-r-md")}>{count(g.stuck)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Nothing />
      )}
      {all.length > shown && <More onClick={() => setShown(all.length)} />}
    </section>
  )
}

const ISSUE_COLUMNS: [RowSort, string, string?][] = [
  ["title", "Issue"],
  ["updated", "Quiet", "Time since the last activity"],
  ["created", "Age", "Time since it was opened"],
  ["comments", "Comments"],
]

type IssuesProps = Pick<Props, "choices" | "set" | "q" | "target" | "onIssue"> & { s: Stats; minute: number }
function Issues({ s, choices, set, q, target, onIssue, minute }: IssuesProps) {
  const [shown, setShown] = useState(MORE)
  const { rows: sort, all: every } = choices
  const list = useMemo(() => {
    const found = (every ? s.open : s.stuck).filter((r) => `${r.repo} #${r.number} ${r.title} ${r.labels.join(" ")}`.toLowerCase().includes(words(q)))
    return sorted(found, (r) => (sort.by === "title" ? r.title : sort.by === "comments" ? r.comments : minute - r[sort.by]), sort.down)
  }, [s, every, q, sort, minute])
  return (
    <section aria-label="Issues" className="min-w-0 rounded-xl bg-chart-card p-2">
      <ToggleGroup type="single" aria-label="Issues" className="max-md:h-11 max-md:w-full" value={every ? "all" : "stuck"} onValueChange={(next) => next && set({ all: next === "all" })}>
        {[
          ["stuck", "Stuck", s.stuck.length] as const,
          ["all", "All open", s.open.length] as const,
        ].map(([id, text, n]) => (
          <ToggleGroupItem key={id} value={id} className="max-md:flex-1">
            {text} <span className="text-xs text-muted-foreground tabular-nums">{count(n)}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {list.length ? (
        <table className="mt-1 w-full text-sm">
          <Heads columns={ISSUE_COLUMNS} sort={sort} onSort={(rows) => set({ rows })} name="title" />
          <tbody>
            {list.slice(0, shown).map((r) => (
              <tr
                key={`${r.repo}#${r.number}`}
                className={cn("cursor-pointer hover:bg-muted", sameIssue(r, target) && "bg-muted")}
                onClick={(e) => {
                  if (!isPlainClick(e)) return
                  e.preventDefault()
                  onIssue(issueOf(r), list.slice(0, 200).map(issueOf))
                }}
              >
                <td className="rounded-l-md px-2 py-1.5">
                  <a href={pathOf(r)} className="block rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                    <span className="line-clamp-2 wrap-anywhere">{r.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {short(r.repo)} #{r.number}
                    </span>
                  </a>
                </td>
                <td className="px-2 text-right tabular-nums" data-time={isoOf(r.updated)}>
                  {ago(isoOf(r.updated))}
                </td>
                <td className="px-2 text-right tabular-nums" data-time={isoOf(r.created)}>
                  {ago(isoOf(r.created))}
                </td>
                <td className="rounded-r-md px-2 text-right tabular-nums">{r.comments}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Nothing />
      )}
      {list.length > shown && <More onClick={() => setShown(shown + 4 * MORE)} />}
    </section>
  )
}
