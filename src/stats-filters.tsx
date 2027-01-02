import { ChartColumnIcon, TableIcon, TagIcon } from "lucide-react"
import { Picker } from "@/board"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { BARS, barsFor, type Choices, CLOSES, PERIODS, STUCK, STUCK_BY } from "@/lib/stats"
import { cn } from "@/lib/utils"
import { Pick } from "@/parts"

// The filters of the stats page. They sit above it, so they must not bring the charts along.
type Props = { choices: Choices; set: (change: Partial<Choices>) => void }
// `out` are the labels that the whole board leaves out.
type LabelProps = Props & { labels: string[]; out: string[]; onOut: (label: string) => void }

const periods = Object.entries(PERIODS) as [Choices["period"], string][]

export function Periods({ choices, set, small }: Props & { small?: boolean }) {
  if (small)
    return (
      <Select value={choices.period} onValueChange={(period) => set({ period: period as Choices["period"] })}>
        <SelectTrigger aria-label="Period">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {periods.map(([id, text]) => (
            <SelectItem key={id} value={id}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  return (
    <ToggleGroup type="single" aria-label="Period" className="max-lg:h-11 max-lg:w-full" value={choices.period} onValueChange={(period) => period && set({ period: period as Choices["period"] })}>
      {periods.map(([id, text]) => (
        <ToggleGroupItem key={id} value={id} className="max-md:text-xs max-lg:min-w-0 max-lg:flex-1 max-lg:px-0">
          {text}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

const kindOf = (label: string) => label.slice(0, Math.max(0, label.indexOf(":")))
// `type:` stands for issues without a type.
export const labelText = (label: string) => label.slice(label.indexOf(":") + 1) || `No ${kindOf(label)}`

type LabelPickerProps = { labels: string[]; picked: string[]; onChange: (labels: string[]) => void; out: string[]; onOut: (label: string) => void; className?: string }
export function LabelPicker({ labels, picked, out, ...rest }: LabelPickerProps) {
  return <Picker what="label" names={[...new Set([...labels, ...picked, ...out])]} picked={picked} out={out} textOf={labelText} noteOf={kindOf} {...rest} />
}
export function Labels({ choices, set, onOut, ...rest }: LabelProps & { className?: string }) {
  const leave = (label: string) => {
    onOut(label)
    if (choices.labels.includes(label)) set({ labels: choices.labels.filter((l) => l !== label) })
  }
  return <LabelPicker picked={choices.labels} onChange={(labels) => set({ labels })} onOut={leave} {...rest} />
}

export function LabelsButton(props: LabelProps) {
  const { labels } = props.choices
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" className="max-w-52 min-w-0 font-normal" aria-label="Filter by label">
          <TagIcon />
          <span className="truncate">{labels.length === 0 ? "All labels" : labels.length === 1 ? labelText(labels[0]) : `${labels.length} labels`}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-1 pt-2">
        <Labels {...props} />
      </PopoverContent>
    </Popover>
  )
}

export function StatsOptions({ choices, set }: Props) {
  const bars = barsFor(choices.period)
  return (
    <>
      <Pick title="Stuck after" options={STUCK} value={choices.stuck} onPick={(stuck) => set({ stuck })} />
      <Pick title="Stuck means" options={STUCK_BY} value={choices.stuckBy} onPick={(stuckBy) => set({ stuckBy })} />
      <Pick title="Closes" options={CLOSES} value={choices.closes} onPick={(closes) => set({ closes })} />
      {bars.length > 0 && (
        <Pick title="Bars" options={Object.fromEntries(bars.map((b) => [b, BARS[b]])) as typeof BARS} value={bars.includes(choices.bars) ? choices.bars : bars[0]} onPick={(bars) => set({ bars })} />
      )}
    </>
  )
}

export function ChartsOrTables({ choices, set, className }: Props & { className?: string }) {
  return (
    <ToggleGroup type="single" aria-label="Show as" className={cn("max-lg:h-11", className)} value={choices.tables ? "tables" : "charts"} onValueChange={(as) => as && set({ tables: as === "tables" })}>
      <ToggleGroupItem value="charts" aria-label="Charts" data-tip="Charts">
        <ChartColumnIcon />
      </ToggleGroupItem>
      <ToggleGroupItem value="tables" aria-label="Tables" data-tip="Tables">
        <TableIcon />
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
