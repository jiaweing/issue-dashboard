import { type TouchEvent, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { scrollsSideways } from "@/lib/touch"

const TIME = 320
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)"
const place = (at: number) => `translateX(${at * 100}%)`

// Tabs whose pages lie side by side on a phone. The page and the mark in the tab bar follow the finger, a tap slides the same way.
// Only the open page and, while it moves, the one beside it are on the page.
export function usePager<T extends string>(pages: readonly T[], page: T, onPage: (page: T) => void, enabled: boolean) {
  const bar = useRef<HTMLDivElement>(null)
  const mark = useRef<HTMLSpanElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const other = useRef<HTMLDivElement>(null)
  const slide = useRef<Animation | null>(null)
  const [beside, setBeside] = useState<{ page: T; side: number } | null>(null)
  const at = pages.indexOf(page)
  // A finger on the screen outlives a render.
  const now = useRef({ at, onPage })
  now.current = { at, onPage }

  const frame = () => track.current!.parentElement!
  // How far the page is scrolled once the tab bar sticks to the top.
  const stuck = () => Math.max(0, frame().getBoundingClientRect().top + scrollY - (bar.current?.offsetHeight ?? 0))

  function move(x: number) {
    track.current!.style.transform = `translateX(${x}px)`
    if (!mark.current) return
    mark.current.style.transition = "none"
    mark.current.style.transform = place(now.current.at - x / frame().clientWidth)
  }
  function rest(x: number) {
    track.current!.style.transform = ""
    if (mark.current) {
      mark.current.style.transition = ""
      mark.current.style.transform = place(now.current.at)
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    const run = track.current!.animate([{ transform: `translateX(${x}px)` }, { transform: "translateX(0)" }], { duration: still ? 0 : TIME, easing: EASE })
    slide.current = run
    run.onfinish = () => {
      if (slide.current !== run) return
      slide.current = null
      setBeside(null)
    }
  }
  function halt() {
    slide.current?.cancel()
    slide.current = null
    if (mark.current) mark.current.style.transition = ""
  }

  // `x` is how far a finger has already moved the page.
  function to(next: T, x = 0) {
    const from = now.current.at
    const step = Math.sign(pages.indexOf(next) - from)
    if (!step) return
    if (!enabled || !track.current) {
      onPage(next)
      return scrollTo(0, 0)
    }
    halt()
    const top = frame().getBoundingClientRect().top
    const scroll = Math.min(scrollY, stuck())
    flushSync(() => {
      setBeside({ page: pages[from], side: -step })
      now.current.onPage(next)
    })
    // The new page starts under the tab bar. The old one keeps its place on the screen while it leaves.
    scrollTo(0, scroll)
    if (other.current) other.current.style.top = `${top - frame().getBoundingClientRect().top}px`
    rest(step * frame().clientWidth + x)
  }

  function onTouchStart(e: TouchEvent) {
    const { clientX: x, clientY: y } = e.touches[0]
    const target = e.target as Element
    // The edges of the screen belong to the phone's own Back gesture.
    if (e.touches.length > 1 || x <= 24 || x >= innerWidth - 24 || scrollsSideways(target)) return
    let start = x
    let moving = false
    let moved = 0
    let speed = 0
    let last = { x, time: e.timeStamp }
    const stop = new AbortController()
    const on = { passive: true, signal: stop.signal }
    // On the touched element itself: a row that is replaced meanwhile still gets its events.
    const listen = (name: "touchmove" | "touchend" | "touchcancel", run: (e: globalThis.TouchEvent) => void) => target.addEventListener(name, run as EventListener, on)

    listen("touchmove", (e) => {
      const { clientX, clientY } = e.touches[0]
      if (!moving) {
        const [wide, high] = [Math.abs(clientX - x), Math.abs(clientY - y)]
        if (e.touches.length > 1) return stop.abort()
        if (Math.max(wide, high) < 8) return
        if (high > wide) return stop.abort()
        moving = true
        start = clientX
        halt()
      }
      speed = (clientX - last.x) / Math.max(1, e.timeStamp - last.time)
      last = { x: clientX, time: e.timeStamp }
      const way = clientX - start
      const side = Math.sign(way)
      const next = pages[now.current.at - side]
      if (side && next) {
        flushSync(() => setBeside((b) => (b?.page === next ? b : { page: next, side: -side })))
        if (other.current) other.current.style.top = `${Math.max(0, scrollY - stuck())}px`
      }
      // At the first and the last page it gives way a little.
      moved = next ? way : way / 4
      move(moved)
    })
    const end = (done: boolean) => {
      stop.abort()
      if (!moving) return
      const side = Math.sign(moved)
      const next = pages[now.current.at - side]
      const flick = Math.abs(speed) > 0.3 ? Math.sign(speed) : 0
      const far = Math.abs(moved) > frame().clientWidth / 2
      if (done && side && next && (flick ? flick === side : far)) to(next, moved)
      else rest(moved)
    }
    listen("touchend", (e) => {
      // A finger that stopped before it let go is no flick.
      if (e.timeStamp - last.time > 80) speed = 0
      end(true)
    })
    listen("touchcancel", () => end(false))
  }

  const shown = pages.filter((p) => p === page || p === beside?.page)
  return {
    bar,
    mark,
    track,
    to,
    markStyle: { transform: place(at) },
    swipe: enabled ? { onTouchStart } : {},
    panes: shown.map((p) => ({ page: p, props: p === page ? {} : { ref: other, inert: true, className: "absolute w-full", style: { left: `calc(${beside!.side} * (100% + 1rem))` } } })),
  }
}
