import { type TouchEvent, useEffect, useRef, useState } from "react"

export const scrollsSideways = (el: Element | null): boolean =>
  !!el && el !== document.body && ((el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) || scrollsSideways(el.parentElement))

// A quick flick to the side goes one step on. The edges of the screen belong to the phone's own Back gesture.
export function useSwipe(onStep: (step: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number; at: number } | null>(null)
  return {
    onTouchStart(e: TouchEvent) {
      const { clientX: x, clientY: y } = e.touches[0]
      from.current = e.touches.length === 1 && x > 24 && x < innerWidth - 24 && !scrollsSideways(e.target as Element) ? { x, y, at: Date.now() } : null
    },
    onTouchEnd(e: TouchEvent) {
      const start = from.current
      from.current = null
      if (!start) return
      const dx = e.changedTouches[0].clientX - start.x
      const dy = e.changedTouches[0].clientY - start.y
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy) && Date.now() - start.at < 700) onStep(dx < 0 ? 1 : -1)
    },
    onTouchCancel() {
      from.current = null
    },
  }
}

const ENOUGH = 70

// Pulling the page down from its top asks for new numbers. Returns how far it is pulled, 0 to 1.
export function usePull(run: () => Promise<unknown>, enabled: boolean) {
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  const latest = useRef(run)
  latest.current = run
  useEffect(() => {
    if (!enabled) return
    let from: { x: number; y: number } | null = null
    let far = 0
    const stop = new AbortController()
    const on = { passive: true, signal: stop.signal }
    addEventListener(
      "touchstart",
      (e) => {
        far = 0
        from = scrollY <= 0 && e.touches.length === 1 && !document.querySelector("[role=dialog]") ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null
      },
      on,
    )
    addEventListener(
      "touchmove",
      (e) => {
        if (!from) return
        const dy = e.touches[0].clientY - from.y
        // A swipe to the side or a scroll is something else.
        if (!far && (dy < 0 || Math.abs(e.touches[0].clientX - from.x) > dy)) return void (from = null)
        // The further, the heavier.
        const next = Math.max(0, Math.min(1, (dy * 0.5) / ENOUGH))
        if (next === 1 && far < 1) navigator.vibrate?.(8)
        far = next
        setPull(next)
      },
      on,
    )
    const end = () => {
      if (!from) return
      from = null
      setPull(0)
      if (far < 1) return
      setBusy(true)
      latest.current().finally(() => setBusy(false))
    }
    addEventListener("touchend", end, on)
    addEventListener(
      "touchcancel",
      () => {
        from = null
        setPull(0)
      },
      on,
    )
    return () => stop.abort()
  }, [enabled])
  return { pull, busy }
}

// Holding a row opens its menu. The click that follows the hold is swallowed.
export function useHold(onHold: (target: Element) => void, enabled: boolean) {
  const timer = useRef(0)
  const from = useRef({ x: 0, y: 0 })
  const held = useRef(false)
  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])
  if (!enabled) return {}
  return {
    onTouchStart(e: TouchEvent) {
      stop()
      held.current = false
      if (e.touches.length > 1) return
      from.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      const target = e.target as Element
      timer.current = window.setTimeout(() => {
        held.current = true
        navigator.vibrate?.(12)
        onHold(target)
      }, 450)
    },
    onTouchMove(e: TouchEvent) {
      if (Math.hypot(e.touches[0].clientX - from.current.x, e.touches[0].clientY - from.current.y) > 10) stop()
    },
    onTouchEnd(e: TouchEvent) {
      stop()
      if (held.current) e.preventDefault()
    },
    onTouchCancel: stop,
    onClickCapture(e: { preventDefault: () => void; stopPropagation: () => void }) {
      if (!held.current) return
      held.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  }
}
