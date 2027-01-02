import type { PointerEvent } from "react"

const START = 5 // px until a press becomes a drag
const EDGE = 36 // px from the edge where the list begins to scroll
const BAR = 16 // px for a scrollbar that lies over the rows

const keysOf = (rows: Iterable<HTMLElement>) => [...new Set([...rows].map((r) => r.dataset.key!))]

// As in a file manager: a plain drag starts over, Shift adds, Ctrl or ⌘ turns each one around.
function asFiles(before: string[], hits: string[], e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
  if (e.shiftKey) return [...new Set([...before, ...hits])]
  if (e.ctrlKey || e.metaKey) return [...before.filter((k) => !hits.includes(k)), ...hits.filter((k) => !before.includes(k))]
  return hits
}

// Over checkboxes, the first one decides: ticked ones are unticked, and the other way round.
export function asBoxes(before: string[], hits: string[], first: string) {
  return before.includes(first) ? before.filter((k) => !hits.includes(k)) : [...new Set([...before, ...hits])]
}

// What scrolls the rows: a box around them, or the page.
function scrollerOf(el: Element | null): Element {
  for (let at = el; at && at !== document.body; at = at.parentElement) if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at
  return document.scrollingElement!
}

// Dragging the mouse over `[data-key]` rows picks all that the frame touches. A finger still scrolls.
export function startMarquee(e: PointerEvent<HTMLElement>, picked: string[], onPick: (keys: string[]) => void, boxes = false) {
  if (e.pointerType !== "mouse" || e.button !== 0) return
  const area = e.currentTarget
  const target = e.target as Element
  const row = target.closest<HTMLElement>("[data-key]")
  if (!area.contains(target) || (!row && target.closest("button, a, input"))) return

  const scroller = scrollerOf(target)
  const isPage = scroller === document.scrollingElement
  // The scrollbar is for scrolling. One that takes no room of its own lies over the rows.
  const width = isPage ? innerWidth : (scroller as HTMLElement).offsetWidth
  const bar = width === scroller.clientWidth && scroller.scrollHeight > scroller.clientHeight ? BAR : 0
  if (e.clientX >= scroller.getBoundingClientRect().left + scroller.clientWidth - bar) return
  const { pointerId, clientX, clientY } = e
  const from = { x: e.clientX, y: e.clientY + scroller.scrollTop }
  let now: { clientX: number; clientY: number; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean } = e.nativeEvent
  let frame: HTMLElement | null = null
  let timer = 0
  let said = picked.join("\n")
  let first = ""
  let scrolled = false
  const stop = new AbortController()
  const on = { signal: stop.signal, capture: true }

  const say = (keys: string[]) => {
    if (keys.join("\n") === said) return
    said = keys.join("\n")
    onPick(keys)
  }
  function draw() {
    const box = isPage ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth } : scroller.getBoundingClientRect()
    const over = now.clientY < box.top + EDGE ? now.clientY - box.top - EDGE : now.clientY > box.bottom - EDGE ? now.clientY - box.bottom + EDGE : 0
    if (over) scroller.scrollTop += Math.max(-24, Math.min(24, over / 2))
    const y = from.y - scroller.scrollTop
    const [left, right] = [Math.min(from.x, now.clientX), Math.max(from.x, now.clientX)]
    const [top, bottom] = [Math.min(y, now.clientY), Math.max(y, now.clientY)]
    const hits = keysOf(
      [...area.querySelectorAll<HTMLElement>("[data-key]")].filter((r) => {
        const at = r.getBoundingClientRect()
        return at.left < right && at.right > left && at.top < bottom && at.bottom > top
      }),
    )
    first ||= row?.dataset.key ?? hits[0] ?? ""
    say(boxes ? asBoxes(picked, hits, first) : asFiles(picked, hits, now))
    const [x1, y1, x2, y2] = [Math.max(left, box.left), Math.max(top, box.top), Math.min(right, box.right), Math.min(bottom, box.bottom)]
    Object.assign(frame!.style, { left: `${x1}px`, top: `${y1}px`, width: `${Math.max(0, x2 - x1)}px`, height: `${Math.max(0, y2 - y1)}px` })
    timer = requestAnimationFrame(draw)
  }
  function end() {
    stop.abort()
    cancelAnimationFrame(timer)
    if (!frame && !scrolled) return
    frame?.remove()
    // The click that follows a drag or the wheel is not one.
    const swallow = (c: Event) => {
      c.preventDefault()
      c.stopPropagation()
    }
    addEventListener("click", swallow, { capture: true, once: true })
    setTimeout(() => removeEventListener("click", swallow, true))
  }

  addEventListener(
    "pointermove",
    (m) => {
      if (m.pointerId !== pointerId) return
      // The release can be missed, such as over a scrollbar or outside the window.
      if (!(m.buttons & 1)) return end()
      now = m
      // Only the way of the mouse counts, not how far the list scrolled.
      if (frame || scrolled || Math.hypot(m.clientX - clientX, m.clientY - clientY) < START) return
      // Rows under the mouse no longer hover, so no tip or preview opens on the way.
      area.setPointerCapture(pointerId)
      getSelection()?.removeAllRanges()
      frame = document.createElement("div")
      frame.className = "pointer-events-none fixed z-[100] rounded-md bg-foreground/15"
      document.body.append(frame)
      draw()
    },
    on,
  )
  addEventListener(
    "pointerup",
    () => {
      // A quick drag can end before its last frame was drawn.
      if (frame) draw()
      end()
    },
    on,
  )
  addEventListener("pointercancel", end, on)
  // Who turns the wheel before dragging wants to scroll. In a drag it takes more rows along.
  addEventListener("wheel", () => void (scrolled ||= !frame), { ...on, passive: true })
  // Of the window. The press also takes the focus away from what had it before.
  addEventListener("blur", (b) => b.target === window && end(), on)
  // Text and pictures in the rows would start a drag of their own.
  addEventListener("selectstart", (s) => s.preventDefault(), on)
  addEventListener("dragstart", (s) => s.preventDefault(), on)
  addEventListener(
    "keydown",
    (k) => {
      if (k.key !== "Escape" || !frame) return
      k.preventDefault()
      k.stopPropagation()
      say(picked)
      end()
    },
    on,
  )
}

const CONTROLS = "a, button, input, textarea, select, label, summary, [data-key], [role=dialog], [role=menu], [role=option], [role=separator], [role=status], [data-radix-popper-content-wrapper], [data-keep]"

// Whether a click landed on nothing, so that it clears what is picked.
export const isOutside = (target: EventTarget | null) => target instanceof Element && target.isConnected && !target.closest(CONTROLS)
export const isCovered = () => !!document.querySelector("[role=dialog], [role=menu], [data-radix-popper-content-wrapper]")
