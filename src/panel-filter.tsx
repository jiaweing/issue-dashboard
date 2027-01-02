import { ListFilterIcon, XIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { Picker } from "@/board"
import { Button } from "@/components/ui/button"
import { ownerOf, short } from "@/lib/issues"
import { peopleOf } from "@/lib/rules"
import { labelsIn } from "@/lib/stats"
import { filtersOf, ISSUE_SORTS, type IssueSort, type Lists, type PanelView, PLAIN, repoOf, SORTS, STATES, titleOf } from "@/lib/view"
import { More, Pick, Pop } from "@/parts"
import { LabelPicker, labelText } from "@/stats-filters"

const PAGES = { accounts: "Accounts", repos: "Repos", labels: "Labels", people: "People" }
type Page = keyof typeof PAGES
const same = (n: string) => n
const none = () => ""

type Props = {
  panel: string
  view: PanelView
  lists: Lists
  // Every repo of the board.
  names: string[]
  onChange: (change: Partial<PanelView>) => void
}

// Filters without the order.
export const UNFILTERED = { accounts: PLAIN.accounts, repos: PLAIN.repos, labels: PLAIN.labels, people: PLAIN.people, state: PLAIN.state }

const sortsFor = (panel: string) => {
  const { repo, ...rest } = ISSUE_SORTS
  return { ...rest, latest: panel === "closed" ? "Latest closes" : rest.latest, ...(repoOf(panel) ? {} : { repo }) } as Record<IssueSort, string>
}

// Sorting and filters of one panel: a button in its head, and beside it what is on.
export function PanelFilter(props: Props) {
  const { panel, view, onChange } = props
  const [page, setPage] = useState<Page | null>(null)
  const [open, setOpen] = useState(false)
  const on = filtersOf(view)
  const title = titleOf(panel)
  const order = panel === "repos" ? view.repoSort !== PLAIN.repoSort && SORTS[view.repoSort] : view.sort !== PLAIN.sort && sortsFor(panel)[view.sort]
  return (
    <div className="ml-auto flex min-w-0 items-center">
      {order && <span className="min-w-0 truncate pr-1 text-xs text-muted-foreground">{order}</span>}
      {on > 0 && (
        <Button variant="ghost" className="h-8 shrink-0 gap-1 px-2 text-xs tabular-nums has-[>svg]:px-2 max-md:h-11" aria-label={`Clear the filters of ${title}`} data-tip="Clear filters" onClick={() => onChange(UNFILTERED)}>
          {on} on
          <XIcon className="size-3.5" />
        </Button>
      )}
      <Pop
        title={page ? PAGES[page] : title}
        className="w-80"
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) setPage(null)
        }}
        onBack={page ? () => setPage(null) : undefined}
        action={
          <Button variant="ghost" className="h-8 max-md:h-11" disabled={page ? !view[page].length : !on && !order} onClick={() => onChange(page ? { [page]: [] } : PLAIN)}>
            Reset
          </Button>
        }
        trigger={
          <Button variant="ghost" size="icon" className="size-8 shrink-0 text-muted-foreground max-md:size-11" aria-label={`Sort and filter ${title}`} data-tip="Sort and filter">
            <ListFilterIcon />
          </Button>
        }
      >
        <Choices {...props} page={page} onPage={setPage} />
      </Pop>
    </div>
  )
}

// Only on the page while it is open, so the lists are not searched for names before.
function Choices({ panel, view, lists, names, onChange, page, onPage }: Props & { page: Page | null; onPage: (page: Page) => void }) {
  const found = useMemo(() => {
    if (panel === "repos") return { labels: [], people: [] }
    const all = lists.all(panel)
    const many = new Map<string, number>()
    for (const i of all) for (const n of peopleOf(i)) many.set(n, (many.get(n) ?? 0) + 1)
    return {
      labels: labelsIn(all.map((i) => ({ repo: i.repo, labels: (i.labels ?? []).map((l) => l.name) })), []).map(([label]) => label),
      people: [...many].sort(([a, n], [b, m]) => m - n || a.localeCompare(b)).map(([n]) => n),
    }
  }, [panel, lists])
  const accounts = useMemo(() => [...new Set(names.map(ownerOf))].sort((a, b) => a.localeCompare(b)), [names])

  const inset = "-mx-3 w-[calc(100%+1.5rem)]"
  const pick = (of: Page) => (list: string[]) => onChange({ [of]: list })
  if (page === "labels") return <LabelPicker labels={found.labels} picked={view.labels} onChange={pick("labels")} className={inset} />
  if (page === "repos") return <Picker names={names} picked={view.repos} onChange={pick("repos")} className={inset} />
  if (page)
    return (
      <Picker
        what={page === "accounts" ? "account" : "name"}
        pictures
        names={page === "accounts" ? accounts : [...new Set([...found.people, ...view.people])]}
        picked={view[page]}
        onChange={pick(page)}
        textOf={same}
        noteOf={none}
        className={inset}
      />
    )

  const more = (of: Page, textOf = same) => (
    <More text={PAGES[of]} onClick={() => onPage(of)}>
      <span className="truncate">{view[of].length > 1 ? view[of].length : view[of].length ? textOf(view[of][0]) : "All"}</span>
    </More>
  )
  if (panel === "repos")
    return (
      <>
        <Pick title="Sort" options={SORTS} value={view.repoSort} onPick={(repoSort) => onChange({ repoSort })} />
        {accounts.length > 1 && more("accounts")}
      </>
    )
  return (
    <>
      <Pick title="Sort" options={sortsFor(panel)} value={view.sort} onPick={(sort) => onChange({ sort })} />
      {panel !== "closed" && <Pick title="State" options={STATES} value={view.state} onPick={(state) => onChange({ state })} />}
      <div>
        {more("labels", labelText)}
        {!repoOf(panel) && more("repos", short)}
        {more("people")}
      </div>
    </>
  )
}
