import { ArrowLeftIcon, ArrowRightIcon, EllipsisIcon, XIcon } from "lucide-react"
import { Fragment, type PointerEvent, type ReactNode, useState } from "react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { cn } from "@/lib/utils"
import { type Board, repoOf, sharesOf, titleOf } from "@/lib/view"
import { Owner } from "@/tip"

// Where each panel was scrolled to, so moving a panel does not lose the place.
const places = new Map<string, number>()
// Another order starts at its top.
export const toTop = (panel: string) => places.delete(panel)

type Props = {
  board: Board
  // The panels that are on screen now: a pinned repo of another account waits in `board`.
  panels: string[]
  onBoard: (board: Board) => void
  countOf: (panel: string) => number
  // Sorting and filters, in the head of the panel.
  tools: (panel: string) => ReactNode
  // Pressing the mouse in a list, on a row or beside it.
  onPress: (e: PointerEvent<HTMLElement>, panel: string) => void
  children: (panel: string) => ReactNode
}

// The lists side by side on a wide screen. Drag an edge to resize, drag a title to move.
export function Panels({ board, panels, onBoard, countOf, tools, onPress, children }: Props) {
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<{ panel: string; after: boolean } | null>(null)

  function place(panel: string, at: number) {
    const rest = board.panels.filter((p) => p !== panel)
    onBoard({ ...board, panels: [...rest.slice(0, at), panel, ...rest.slice(at)] })
  }
  function move(panel: string, step: 1 | -1) {
    const other = panels[panels.indexOf(panel) + step]
    place(panel, board.panels.filter((p) => p !== panel).indexOf(other) + (step > 0 ? 1 : 0))
  }

  return (
    <div className="h-full overflow-x-auto overflow-y-hidden">
      <ResizablePanelGroup
        key={panels.join(" ")}
        defaultLayout={sharesOf({ ...board, panels })}
        onLayoutChanged={(layout, { isUserInteraction }) => isUserInteraction && onBoard({ ...board, sizes: { ...board.sizes, ...layout } })}
        style={{ minWidth: panels.length * 250 }}
      >
        {panels.map((panel, at) => (
          <Fragment key={panel}>
            {at > 0 && <ResizableHandle aria-label={`Width of ${titleOf(panels[at - 1])}`} />}
            <ResizablePanel id={panel} minSize={230}>
              <section
                aria-label={titleOf(panel)}
                className={cn("group/panel relative flex h-full flex-col overflow-hidden rounded-xl bg-muted/50 dark:bg-card", drag === panel && "opacity-50")}
                onDragOver={(e) => {
                  if (!drag || drag === panel) return
                  e.preventDefault()
                  const { left, width } = e.currentTarget.getBoundingClientRect()
                  const after = e.clientX > left + width / 2
                  if (over?.panel !== panel || over.after !== after) setOver({ panel, after })
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  if (drag && over) place(drag, board.panels.filter((p) => p !== drag).indexOf(over.panel) + (over.after ? 1 : 0))
                  setDrag(null)
                  setOver(null)
                }}
              >
                {drag && over?.panel === panel && <span aria-hidden className={cn("absolute inset-y-2 z-10 w-1 rounded-full bg-foreground/50", over.after ? "right-0" : "left-0")} />}
                <div
                  draggable
                  className="flex shrink-0 cursor-grab items-center gap-2 pt-2 pr-2 pb-1 pl-4 active:cursor-grabbing"
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move"
                    e.dataTransfer.setData("text/plain", titleOf(panel))
                    setDrag(panel)
                  }}
                  onDragEnd={() => {
                    setDrag(null)
                    setOver(null)
                  }}
                >
                  {repoOf(panel) && <Owner repo={repoOf(panel)!} size={18} />}
                  <h2 className="min-w-12 truncate text-sm font-medium">{titleOf(panel)}</h2>
                  <span className="text-xs text-muted-foreground tabular-nums">{countOf(panel)}</span>
                  {tools(panel)}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="-ml-2 size-8 text-muted-foreground" aria-label={`Options of ${titleOf(panel)}`}>
                        <EllipsisIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem disabled={at === 0} onSelect={() => move(panel, -1)}>
                        <ArrowLeftIcon />
                        Move left
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={at === panels.length - 1} onSelect={() => move(panel, 1)}>
                        <ArrowRightIcon />
                        Move right
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={panels.length === 1} onSelect={() => onBoard({ ...board, panels: board.panels.filter((p) => p !== panel) })}>
                        <XIcon />
                        Close
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div
                  ref={(el) => {
                    if (el) el.scrollTop = places.get(panel) ?? 0
                  }}
                  onScroll={(e) => places.set(panel, e.currentTarget.scrollTop)}
                  className="min-h-0 flex-1 overflow-y-auto p-1"
                  onPointerDown={(e) => onPress(e, panel)}
                >
                  {children(panel)}
                </div>
              </section>
            </ResizablePanel>
          </Fragment>
        ))}
      </ResizablePanelGroup>
    </div>
  )
}
