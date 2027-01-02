import { XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { focusPanel } from "@/lib/card-focus"

// Every word must be in one of the texts.
export function isIn(q: string, ...texts: (string | undefined)[]) {
  const all = texts.join(" ").toLowerCase()
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word))
}

type Props = { panel: string; name: string; text: string; onText: (text: string | null) => void }

// The field that narrows one panel while it is there. Escape takes it away, Enter goes to the cards.
export function PanelFind({ panel, name, text, onText }: Props) {
  const close = () => {
    onText(null)
    requestAnimationFrame(() => focusPanel(panel))
  }
  return (
    <div className="sticky top-0 z-10 flex items-center p-1 max-lg:top-16">
      <Input
        autoFocus
        data-find={panel}
        aria-label={`Filter ${name}`}
        placeholder={`Filter ${name}`}
        autoComplete="off"
        className="bg-popover pr-10 max-md:h-11 dark:bg-popover"
        value={text}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key !== "Escape" && e.key !== "Enter" && e.key !== "ArrowDown") return
          e.preventDefault()
          if (e.key === "Escape") close()
          else focusPanel(panel)
        }}
      />
      <Button variant="ghost" size="icon" className="absolute right-1 size-8 text-muted-foreground max-md:size-11" aria-label="Clear the filter" onClick={close}>
        <XIcon />
      </Button>
    </div>
  )
}
