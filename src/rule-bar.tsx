import { EyeIcon, EyeOffIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { flip, type Hidden, isTime, onlyCond, type Rule, takeOut, titleOfRule } from "@/lib/rules"
import { cn } from "@/lib/utils"

type ChipsProps = {
  rules: Rule[]
  // The panel, or the whole board.
  place: string
  onRules: (change: (rules: Rule[]) => Rule[], note?: string) => void
  // A rule that is more than one question opens in the window.
  onEdit: (rule: Rule) => void
  className?: string
}

// The rules of one place. A click turns "is" into "is not" and back, the cross takes the rule away.
export function RuleChips({ rules, place, onRules, onEdit, className }: ChipsProps) {
  return rules
    .filter((rule) => !rule.off && rule.in.includes(place))
    .map((rule) => {
      const text = titleOfRule(rule)
      const c = rule.name ? null : onlyCond(rule)
      const tip = !c ? "Edit this rule" : isTime(c.field) ? "Turn around" : c.not ? "Turn into “is”" : "Turn into “is not”"
      return (
        <span key={rule.id} data-rule={rule.id} className={cn("flex max-w-full min-w-0 items-center rounded-md bg-foreground/10 max-md:h-11", className)}>
          <Button variant="ghost" className="h-full min-w-0 shrink rounded-[inherit] pr-1 font-normal" data-tip={`${text}\n${tip}`} onClick={() => (c ? onRules((all) => flip(all, rule)) : onEdit(rule))}>
            <span className="max-w-60 truncate">{text}</span>
          </Button>
          <Button variant="ghost" size="icon" className="h-full w-8 shrink-0 rounded-[inherit] text-muted-foreground max-md:w-11" aria-label={`Remove the rule ${text}`} onClick={() => onRules((all) => takeOut(all, rule, place), "Rule removed")}>
            <XIcon />
          </Button>
        </span>
      )
    })
}

// How many cards the rules leave out of a list. A click shows them, another one goes back.
export function HiddenCount({ hidden, on, onPeek }: { hidden: Hidden<unknown>; on: boolean; onPeek: (on: boolean) => void }) {
  const n = hidden.list.length
  if (!n) return null
  const Icon = on ? EyeIcon : EyeOffIcon
  return (
    <Button variant="ghost" className={cn("h-7 min-w-0 shrink gap-1.5 px-2 text-xs font-normal text-muted-foreground has-[>svg]:px-2 max-md:h-11", on && "bg-foreground/10")} aria-pressed={on} onClick={() => onPeek(!on)}>
      <Icon className="size-3.5" />
      <span className="truncate">{on ? `Showing ${n} hidden, go back` : `${n} hidden by ${hidden.rules} ${hidden.rules === 1 ? "rule" : "rules"}`}</span>
    </Button>
  )
}
