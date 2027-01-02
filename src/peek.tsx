import { HoverCard as HoverCardPrimitive } from "radix-ui"
import { useEffect, useRef, useState } from "react"
import { HoverCard, HoverCardContent } from "@/components/ui/hover-card"
import { Html } from "@/html"
import { Tags, useDetail } from "@/issue-panel"
import { ago, type Issue, type Target } from "@/lib/issues"
import { Avatar } from "@/tip"

let show: ((card: HTMLElement) => void) | null = null
let shutBy: Event | null = null
/** Opens the card of a row with the keyboard. */
export const peekAt = (card: HTMLElement | null) => card && show?.(card)
/** Whether this key has just closed the card. */
export const isPeekShut = (e: Event) => shutBy === e

type Props = { find: (key: string) => Issue | undefined; repos: Set<string>; onOpen: (t: Target) => void }

// One card for the whole page: resting on an element with `data-peek` shows the latest comment of that issue.
export function Peek({ find, repos, onOpen }: Props) {
  const [at, setAt] = useState<{ key: string; row: boolean; rect: DOMRect } | null>(null)
  const [open, setOpen] = useState(false)
  const isOpen = useRef(false)
  isOpen.current = open
  const timer = useRef(0)
  const wait = (ms: number, run: () => void) => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(run, ms)
  }

  useEffect(() => {
    let over: HTMLElement | null = null
    let byKey = 0
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !(e.target instanceof Element)) return
      if (e.target.closest("[data-slot=hover-card-content]")) {
        over = null
        return clearTimeout(timer.current)
      }
      const el = e.target.closest<HTMLElement>("[data-peek]")
      if (el === over) return
      over = el
      if (!el) return wait(200, () => setOpen(false))
      wait(450, () => {
        if (!el.isConnected) return
        setAt({ key: el.dataset.peek!, row: el.hasAttribute("data-key"), rect: el.getBoundingClientRect() })
        setOpen(true)
      })
    }
    const hide = (e: Event) => {
      if (e.target instanceof Element && e.target.closest("[data-slot=hover-card-content]")) return
      clearTimeout(timer.current)
      if (e.type !== "scroll") clearTimeout(byKey)
      over = null
      if (isOpen.current && !(e instanceof KeyboardEvent && /^(Shift|Control|Alt|Meta)$/.test(e.key))) shutBy = e
      setOpen(false)
    }
    show = (card) => {
      clearTimeout(byKey)
      // Going to a card scrolls the list, and a scroll closes this.
      byKey = window.setTimeout(() => {
        if (!card.isConnected) return
        setAt({ key: card.dataset.key!, row: true, rect: card.getBoundingClientRect() })
        setOpen(true)
      }, 60)
    }
    const stop = new AbortController()
    const on = { capture: true, passive: true, signal: stop.signal }
    document.addEventListener("pointerover", onOver, on)
    for (const name of ["scroll", "pointerdown", "keydown", "contextmenu"]) document.addEventListener(name, hide, on)
    return () => {
      stop.abort()
      clearTimeout(timer.current)
      clearTimeout(byKey)
      show = null
    }
  }, [])

  const issue = at ? find(at.key) : undefined
  return (
    <HoverCard open={open && !!issue} onOpenChange={(o) => !o && setOpen(false)} closeDelay={200}>
      <HoverCardPrimitive.Trigger asChild>
        <span aria-hidden className="pointer-events-none fixed" style={at ? { left: at.rect.left, top: at.rect.top, width: at.rect.width, height: at.rect.height } : { left: 0, top: 0 }} />
      </HoverCardPrimitive.Trigger>
      <HoverCardContent
        side="right"
        align="start"
        sideOffset={12}
        collisionPadding={12}
        data-pictures=""
        className="max-h-[min(26rem,var(--radix-hover-card-content-available-height))] w-[min(28rem,var(--radix-hover-card-content-available-width))] space-y-3 overflow-y-auto overscroll-contain"
      >
        {issue && at && <Full issue={issue} row={at.row} repos={repos} onOpen={onOpen} />}
      </HoverCardContent>
    </HoverCard>
  )
}

function Full({ issue, row, repos, onOpen }: { issue: Issue; row: boolean; repos: Set<string>; onOpen: (t: Target) => void }) {
  const { detail } = useDetail(issue, issue.updatedAt)
  const last = detail?.comments.at(-1)
  const by = last ?? issue.comment
  return (
    <>
      {row && (
        <div className="space-y-2">
          <p className="text-sm font-medium wrap-anywhere">{issue.title}</p>
          <Tags labels={issue.labels} />
        </div>
      )}
      {by && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Avatar login={by.by} path={by.avatar} size={20} />
          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{by.by}</span>
          {ago(by.at)} ago
        </p>
      )}
      {last ? <Html html={last.html} repos={repos} onOpen={onOpen} /> : issue.comment ? <p className="text-sm wrap-anywhere">{issue.comment.text}</p> : detail?.html && <Html html={detail.html} repos={repos} onOpen={onOpen} />}
    </>
  )
}
