import { ArrowLeftIcon, ChevronRightIcon, EyeIcon, EyeOffIcon, UserIcon } from "lucide-react"
import { type ReactNode, use, useState } from "react"
import { Gap, InDrawer, Item } from "@/board"
import { Button } from "@/components/ui/button"
import { ContextMenuPortal, ContextMenuRadioGroup, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger } from "@/components/ui/context-menu"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { type Issue, ownerOf, short } from "@/lib/issues"
import { type Fact, factOfLabel, FIELDS, hide, peopleOf, type Rule, showOnly, valueText, WHOLE } from "@/lib/rules"
import { Owner } from "@/tip"

// Hide this, and show only this: the rules that a right click makes out of a card or a repo.

type Choice = { fact: Fact; text: string; face: ReactNode }
const ofRepos = (repos: string[]): Choice[] => {
  const owners = [...new Set(repos.map(ownerOf))]
  return [
    { fact: { field: "repo", values: repos }, text: repos.length === 1 ? short(repos[0]) : `${repos.length} repos`, face: <Owner repo={repos[0]} size={16} /> },
    ...(owners.length === 1 ? [{ fact: { field: "owner" as const, values: owners }, text: owners[0], face: <Owner repo={repos[0]} size={16} /> }] : []),
  ]
}
export const choicesOfRepos = ofRepos
// Of many issues only the repos, because their labels and people differ.
export function choicesOfIssues(issues: Issue[]): Choice[] {
  const repos = ofRepos([...new Set(issues.map((i) => i.repo))])
  if (issues.length !== 1) return repos
  const [issue] = issues
  return [
    ...repos,
    ...(issue.labels ?? []).map((l) => {
      const fact = factOfLabel(l.name)
      return { fact, text: valueText(fact.field, fact.values[0]), face: <span className="mx-1 size-2 shrink-0 rounded-full" style={{ backgroundColor: `#${l.color}` }} /> }
    }),
    ...peopleOf(issue).map((n) => ({ fact: { field: "person" as const, values: [n] }, text: n, face: <UserIcon /> })),
  ]
}

const DOES = {
  hide: { title: "Hide this", Icon: EyeOffIcon, run: hide, note: (text: string) => `${text} is hidden` },
  only: { title: "Show only this", Icon: EyeIcon, run: showOnly, note: (text: string) => `Only ${text} is shown` },
}
type Does = keyof typeof DOES
// The last choice is the next one too.
let lastWhole = true

type Props = {
  choices: Choice[]
  panel: string
  // What the panel is called on this board.
  name: string
  onRules: (change: (rules: Rule[]) => Rule[], note: string) => void
  // The rest of the menu. On phones the choices take its place, in the same drawer.
  children: (items: ReactNode) => ReactNode
}
export function RuleMenu({ choices, panel, name, onRules, children }: Props) {
  const inDrawer = !!use(InDrawer)
  const [page, setPage] = useState<Does | null>(null)
  const [isWhole, setWhole] = useState(lastWhole)
  const place = isWhole ? WHOLE : panel
  const pick = (to: string) => {
    lastWhole = to === WHOLE
    setWhole(lastWhole)
  }
  const rows = (does: Does) =>
    choices.map(({ fact, text, face }) => (
      <Item key={`${fact.field} ${fact.values}`} onSelect={() => onRules((rules) => DOES[does].run(rules, place, fact), DOES[does].note(text))}>
        {face}
        <span className="min-w-0 truncate">{text}</span>
        <span className="ml-auto pl-2 text-xs text-muted-foreground">{FIELDS[fact.field]}</span>
      </Item>
    ))
  const all = Object.keys(DOES) as Does[]

  if (!inDrawer)
    return children(
      <>
        <Gap />
        {all.map((does) => {
          const { title, Icon } = DOES[does]
          return (
            <ContextMenuSub key={does}>
              <ContextMenuSubTrigger className="gap-2">
                <Icon />
                {title}
              </ContextMenuSubTrigger>
              <ContextMenuPortal>
                <ContextMenuSubContent className="max-h-(--radix-context-menu-content-available-height) w-60 overflow-y-auto">
                  <ContextMenuRadioGroup value={place} onValueChange={pick}>
                    {[WHOLE, panel].map((id) => (
                      <ContextMenuRadioItem key={id} value={id} onSelect={(e) => e.preventDefault()}>
                        <span className="truncate">{id === WHOLE ? "On the whole board" : `In ${name}`}</span>
                      </ContextMenuRadioItem>
                    ))}
                  </ContextMenuRadioGroup>
                  <ContextMenuSeparator />
                  {rows(does)}
                </ContextMenuSubContent>
              </ContextMenuPortal>
            </ContextMenuSub>
          )
        })}
      </>,
    )
  if (page)
    return (
      <>
        <div className="flex items-center gap-1 text-sm font-medium">
          <Button variant="ghost" size="icon" className="size-11" aria-label="Back" onClick={() => setPage(null)}>
            <ArrowLeftIcon />
          </Button>
          {DOES[page].title}
        </div>
        <ToggleGroup type="single" aria-label="Where" className="mx-3 mb-2 h-11 w-auto" value={place} onValueChange={(to) => to && pick(to)}>
          {[WHOLE, panel].map((id) => (
            <ToggleGroupItem key={id} value={id} className="min-w-0 flex-1">
              <span className="truncate">{id === WHOLE ? "Whole board" : name}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {rows(page)}
      </>
    )
  return children(
    <>
      <Gap />
      {all.map((does) => {
        const { title, Icon } = DOES[does]
        return (
          <Button key={does} variant="ghost" className="h-11 w-full justify-start gap-3 px-3 font-normal [&_svg]:text-muted-foreground" onClick={() => setPage(does)}>
            <Icon />
            {title}
            <ChevronRightIcon className="ml-auto" />
          </Button>
        )
      })}
    </>,
  )
}
