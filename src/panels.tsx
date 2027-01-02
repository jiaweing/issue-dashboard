import { ArrowLeftIcon, ArrowRightIcon, EllipsisIcon, XIcon } from "lucide-react"
import { type Dispatch, Fragment, type PointerEvent, type ReactNode, type SetStateAction, useLayoutEffect, useRef } from "react"
import type { GroupImperativeHandle } from "react-resizable-panels"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { Editable } from "@/editable"
import { say } from "@/lib/actions"
import { fillOrder, sortHandle, useSortable } from "@/lib/panel-drag"
import { type Board, nameOf, repoOf, sharesOf, withName } from "@/lib/view"
import { Owner } from "@/tip"

// Where each panel was scrolled to, so moving a panel does not lose the place.
const places = new Map<string, number>()
// Another order starts at its top.
export const toTop = (panel: string) => places.delete(panel)

type Props = {
  board: Board
  // The panels that are on screen now: a pinned repo of another account waits in `board`.
  panels: string[]
  onBoard: Dispatch<SetStateAction<Board>>
  countOf: (panel: string) => number
  // Sorting and filters, in the head of the panel.
  tools: (panel: string) => ReactNode
  // Pressing the mouse in a list, on a row or beside it.
  onPress: (e: PointerEvent<HTMLElement>, panel: string) => void
  children: (panel: string) => ReactNode
}

// The lists side by side on a wide screen. Drag an edge to resize, drag the head to move, click the name to rename.
export function Panels({ board, panels, onBoard, countOf, tools, onPress, children }: Props) {
  const sort = useSortable({
    items: panels,
    axis: "x",
    labelOf: (panel) => nameOf(board, panel),
    onReorder: (next) => onBoard((now) => ({ ...now, panels: fillOrder(now.panels, next) })),
  })
  const { ref, ...list } = sort.listProps
  const group = useRef<GroupImperativeHandle>(null)
  const order = panels.join(" ")
  const shares = useRef({})
  shares.current = sharesOf({ ...board, panels })
  // The group remembers the widths of every order it had. They belong to the panels, so they go along.
  useLayoutEffect(() => {
    queueMicrotask(() => group.current?.setLayout(shares.current))
  }, [order])

  function rename(panel: string, name: string) {
    const before = nameOf(board, panel)
    onBoard((now) => withName(now, panel, name))
    say("Panel renamed", {
      undo: () => {
        onBoard((now) => withName(now, panel, before))
        say("Name restored")
      },
    })
  }

  return (
    <div className="h-full overflow-x-auto overflow-y-hidden">
      <p aria-live="polite" className="sr-only">
        {sort.message}
      </p>
      <ResizablePanelGroup
        // Another order moves the panels that are there. Only other panels begin anew.
        key={[...panels].sort().join(" ")}
        {...list}
        elementRef={ref}
        groupRef={group}
        className="[&[data-sorting]>[data-slot=resizable-handle]]:opacity-0"
        defaultLayout={shares.current}
        onLayoutChanged={(layout, { isUserInteraction }) => isUserInteraction && onBoard((now) => ({ ...now, sizes: { ...now.sizes, ...layout } }))}
        style={{ minWidth: panels.length * 250 }}
      >
        {panels.map((panel, at) => (
          <Fragment key={panel}>
            {at > 0 && <ResizableHandle aria-label={`Width of ${nameOf(board, panels[at - 1])}`} />}
            <ResizablePanel id={panel} minSize={230} {...sort.itemProps(panel)}>
              <section
                aria-label={nameOf(board, panel)}
                data-sort-float
                // Lifted, it looks the same but lets nothing through.
                className="relative flex h-full flex-col overflow-hidden rounded-xl bg-muted/50 data-dragging:bg-[color-mix(in_oklab,var(--muted)_50%,var(--background))] data-[dragging=lift]:shadow-2xl dark:bg-card dark:data-dragging:bg-card"
              >
                <div {...sortHandle} className="flex shrink-0 cursor-grab items-center gap-2 pt-2 pr-2 pb-1 pl-4 in-data-dragging:cursor-grabbing">
                  {repoOf(panel) && <Owner repo={repoOf(panel)!} size={18} />}
                  <h2 data-keep className="flex min-w-12 text-sm font-medium">
                    <Editable className="truncate in-data-dragging:cursor-grabbing!" value={nameOf(board, panel)} label="Name of the panel" maxLength={60} onSave={(name) => rename(panel, name)} />
                  </h2>
                  <span className="text-xs text-muted-foreground tabular-nums">{countOf(panel)}</span>
                  {tools(panel)}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="-ml-2 size-8 text-muted-foreground" aria-label={`Options of ${nameOf(board, panel)}`}>
                        <EllipsisIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem disabled={at === 0} onSelect={() => sort.move(panel, -1)}>
                        <ArrowLeftIcon />
                        Move left
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={at === panels.length - 1} onSelect={() => sort.move(panel, 1)}>
                        <ArrowRightIcon />
                        Move right
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={panels.length === 1} onSelect={() => onBoard((now) => ({ ...now, panels: now.panels.filter((p) => p !== panel) }))}>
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
