import { GripVerticalIcon } from "lucide-react"
import type { ReactNode } from "react"
import { short } from "@/lib/issues"
import { sortGrip, useSortable } from "@/lib/panel-drag"

type Props = { names: string[]; onOrder: (names: string[]) => void; children: (name: string) => ReactNode }

// Repos in an order of one's own. Dragging over the rows picks them and holding one opens its menu, so each has a grip.
export function OwnOrder({ names, onOrder, children }: Props) {
  const sort = useSortable({ items: names, axis: "y", labelOf: short, onReorder: onOrder })
  return (
    <>
      <p aria-live="polite" className="sr-only">
        {sort.message}
      </p>
      <div {...sort.listProps}>
        {names.map((name) => (
          <div key={name} {...sort.itemProps(name)} className="flex items-center rounded-md data-dragging:bg-popover data-[dragging=lift]:shadow-lg">
            <div className="min-w-0 flex-1">{children(name)}</div>
            {/* The keyboard moves the row itself, with Ctrl and an arrow. */}
            <button type="button" tabIndex={-1} aria-hidden data-tip="Drag to move" {...sortGrip} className="flex h-11 w-7 shrink-0 cursor-grab items-center justify-center text-muted-foreground in-data-dragging:cursor-grabbing max-md:w-11">
              <GripVerticalIcon className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </>
  )
}
