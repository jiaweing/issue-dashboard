// Putting things in order by dragging them or with the keyboard. This file knows nothing about the app around it.
import { createElement, type KeyboardEvent, type PointerEvent, useCallback, useRef, useState } from "react"
import { createPortal, flushSync } from "react-dom"

const START = 4 // px until a press becomes a drag
const HOLD = 300 // ms that a finger holds an item until it is lifted
const SLIP = 10 // px that a finger may move meanwhile
const EDGE = 48 // px from the edge where the list begins to scroll
const FASTEST = 1 // px per ms
const TIME = 180
const EASE = "cubic-bezier(0.2, 0, 0, 1)"

const LIST = "[data-sort-list]"
const ITEM = "[data-sort-key]"
// The part of an item that leaves the list while it is dragged. The item itself stays and keeps the space.
const FLOAT = "[data-sort-float]"
const TEXT = "input, textarea, select, [contenteditable]:not([contenteditable=false])"
// What a press inside a handle is for, if not for dragging.
const OWN = `${TEXT}, [aria-haspopup], [data-no-drag]`

export type Axis = "x" | "y"
export type Box = { start: number; size: number }
type Options = { axis: Axis; onDrop: (key: string, order: string[]) => void }

export function moveItem<T>(items: T[], from: number, to: number) {
  const rest = items.filter((_, i) => i !== from)
  return [...rest.slice(0, to), items[from], ...rest.slice(to)]
}

// The place of the item that was at `from` and now begins at `start`. It takes the place of every item whose middle it covers.
export function placeAt(boxes: Box[], from: number, start: number) {
  const end = start + boxes[from].size
  const middle = (box: Box) => box.start + box.size / 2
  const behind = boxes.filter((box, i) => i < from && middle(box) > start).length
  const ahead = boxes.filter((box, i) => i > from && middle(box) < end).length
  return from - behind + ahead
}

// How far each item moves when one goes to another place. The sizes may differ, the gaps stay where they are.
export function shifts(boxes: Box[], from: number, to: number) {
  const result = boxes.map(() => 0)
  let at = boxes[0].start
  moveItem([...boxes.keys()], from, to).forEach((i, place) => {
    result[i] = at - boxes[i].start
    const next = boxes[place + 1]
    at += boxes[i].size + (next ? next.start - boxes[place].start - boxes[place].size : 0)
  })
  return result
}

// An order of some of the items, put into the order of all of them. What is not in it keeps its place.
export function fillOrder(all: string[], shown: string[]) {
  const known = [...all, ...shown.filter((key) => !all.includes(key))]
  const left = [...shown]
  return known.map((key) => (shown.includes(key) ? left.shift()! : key))
}

// The items of this list, without those of a list inside an item.
export const sortItems = (list: Element) => [...list.querySelectorAll<HTMLElement>(ITEM)].filter((item) => item.closest(LIST) === list)

// The item of this list that an element is in, also from inside a list of its own.
export function sortItemAt(list: Element, target: Element) {
  let item = target.closest<HTMLElement>(ITEM)
  while (item && item.closest(LIST) !== list) item = item.parentElement?.closest<HTMLElement>(ITEM) ?? null
  return item
}

const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const keyOf = (item: HTMLElement) => item.dataset.sortKey!

function scrollerOf(el: Element, axis: Axis): Element {
  for (let at: Element | null = el; at && at !== document.body; at = at.parentElement) {
    const isLonger = axis === "x" ? at.scrollWidth > at.clientWidth : at.scrollHeight > at.clientHeight
    if (isLonger && /auto|scroll/.test(getComputedStyle(at)[axis === "x" ? "overflowX" : "overflowY"])) return at
  }
  return document.scrollingElement!
}

// The click that follows a drag is not one.
function swallowClick(isDown: boolean, isTouch: boolean) {
  const stop = new AbortController()
  const on = { capture: true, signal: stop.signal }
  const later = () => setTimeout(() => stop.abort(), isTouch ? 100 : 0)
  addEventListener(
    "click",
    (e) => {
      e.preventDefault()
      e.stopPropagation()
      stop.abort()
    },
    on,
  )
  addEventListener("touchend", (e) => e.cancelable && e.preventDefault(), { ...on, passive: false })
  addEventListener("pointerdown", () => stop.abort(), on)
  // After Escape the button or the finger is still down.
  if (isDown) for (const name of ["pointerup", "pointercancel"]) addEventListener(name, later, on)
  else later()
}

const lists = new WeakMap<Element, { current: Options }>()
const settling = new WeakMap<Element, () => void>()
let isBusy = false

// Call it on `pointerdown` of a handle. React is only asked once the item is dropped, so nothing renders on the way.
export function startDragSort(event: PointerEvent<HTMLElement>) {
  const handle = event.currentTarget
  const list = handle.closest<HTMLElement>(LIST)
  const item = list && sortItemAt(list, handle)
  const options = list && lists.get(list)?.current
  const target = event.target as Element
  const own = target.closest(OWN)
  // React also sends the presses in a menu that was opened from the handle and lies elsewhere in the page.
  if (!handle.contains(target) || (own && own !== handle && handle.contains(own))) return
  if (isBusy || event.button !== 0 || !item || !options) return
  const waits = handle.dataset.sortHandle === "hold" && event.pointerType !== "mouse"
  // A grip is for nothing else, and lies on something that may also be dragged.
  if (handle.dataset.sortHandle !== "hold") event.stopPropagation()
  settling.get(list)?.()
  isBusy = true

  const { axis } = options
  const isTouch = event.pointerType === "touch"
  const { pointerId } = event
  const press = { x: event.clientX, y: event.clientY }
  const float = item.querySelector<HTMLElement>(FLOAT)
  const moved = float ?? item
  const scroller = scrollerOf(list, axis)
  const isPage = scroller === document.scrollingElement
  const pointer = { ...press }
  const from = { ...press }
  let items: HTMLElement[] = []
  let boxes: Box[] = []
  let view: Box = { start: 0, size: 0 }
  let at = 0
  let to = 0
  let grab = 0 // where in the item the pointer is
  let scroll = 0
  let time = 0
  let timer = 0
  let isLifted = false
  const stop = new AbortController()
  const on = { capture: true, signal: stop.signal }
  const watch = new MutationObserver(() => (item.isConnected ? measure() : end(false)))
  const hold = waits ? window.setTimeout(lift, HOLD) : 0

  const scrolled = () => (axis === "x" ? scroller.scrollLeft : scroller.scrollTop)
  const boxOf = (el: Element, by = 0): Box => {
    const { left, top, width, height } = el.getBoundingClientRect()
    return axis === "x" ? { start: left + by, size: width } : { start: top + by, size: height }
  }
  const along = (by: number) => (axis === "x" ? `${by}px 0px` : `0px ${by}px`)
  const motion = (...names: string[]) => (isStill() ? "none" : names.map((name) => `${name} ${TIME}ms ${EASE}`).join(", "))

  // Also when a row comes or goes on the way.
  function measure() {
    for (const el of items) Object.assign(el.style, { transition: "none", translate: "", scale: "" })
    items = sortItems(list!)
    at = items.indexOf(item!)
    boxes = items.map((el) => boxOf(el, scrolled()))
    to = at
    for (const el of items) if (el !== item) Object.assign(el.style, { transition: motion("translate"), willChange: "translate" })
    if (!isLifted) return
    // Where the others were is gone with the old places.
    place()
    paint()
  }
  function lift() {
    if (!item!.isConnected || sortItems(list!).length < 2) return end(false)
    measure()
    isLifted = true
    scroll = scrolled()
    // A drawer goes on below the screen.
    const whole = { start: 0, size: axis === "x" ? innerWidth : innerHeight }
    const part = isPage ? whole : boxOf(scroller)
    const start = Math.max(0, part.start)
    view = { start, size: Math.min(whole.size, part.start + part.size) - start }
    Object.assign(from, pointer)
    grab = pointer[axis] + scroll - boxes[at].start
    try {
      list!.setPointerCapture(pointerId)
    } catch {
      // The finger is gone. `pointerup` or `pointercancel` follows.
    }
    getSelection()?.removeAllRanges()
    if (waits) navigator.vibrate?.(12)
    watch.observe(item!.parentElement!, { childList: true })

    const box = moved.getBoundingClientRect()
    // Without a position, `z-index` does nothing.
    if (!float) item!.style.position = "relative"
    else Object.assign(float.style, { position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
    Object.assign(moved.style, { zIndex: "50", willChange: "translate", transformOrigin: `${pointer.x - box.left}px ${pointer.y - box.top}px` })
    list!.style.cursor = "grabbing"
    list!.dataset.sorting = ""
    moved.dataset.dragging = "lift"
    paint()
    time = performance.now()
    timer = requestAnimationFrame(draw)
  }
  function paint() {
    Object.assign(moved.style, { transition: motion("scale", "box-shadow"), scale: isStill() ? "" : "1.02" })
  }
  function place() {
    let start = pointer[axis] + scrolled() - grab
    if (float) float.style.translate = `${pointer.x - from.x}px ${pointer.y - from.y}px`
    else {
      // A row stays in its column.
      const last = boxes[boxes.length - 1]
      start = Math.max(boxes[0].start, Math.min(last.start + last.size - boxes[at].size, start))
      item!.style.translate = along(start - boxes[at].start)
    }
    const next = placeAt(boxes, at, start)
    if (next === to) return
    to = next
    shifts(boxes, at, to).forEach((by, i) => i !== at && (items[i].style.translate = along(by)))
  }
  function draw(now: number) {
    const past = Math.min(32, now - time)
    time = now
    const before = view.start + EDGE - pointer[axis]
    const after = pointer[axis] - view.start - view.size + EDGE
    const way = Math.sign(pointer[axis] - from[axis])
    // Lifted near an edge, it does not scroll until it goes there.
    const by = before > 0 && way < 0 ? -before : after > 0 && way > 0 ? after : 0
    if (by) {
      // The browser may round, so the exact place is kept here.
      if (Math.abs(scroll - scrolled()) > 1) scroll = scrolled()
      const end = axis === "x" ? scroller.scrollWidth - scroller.clientWidth : scroller.scrollHeight - scroller.clientHeight
      scroll = Math.max(0, Math.min(end, scroll + (past * FASTEST * Math.max(-EDGE, Math.min(EDGE, by))) / EDGE))
      if (axis === "x") scroller.scrollLeft = scroll
      else scroller.scrollTop = scroll
    }
    place()
    timer = requestAnimationFrame(draw)
  }

  function end(isKept: boolean, isDown = false) {
    // A quick drag can end before its last step was drawn.
    if (isLifted && isKept) place()
    stop.abort()
    watch.disconnect()
    clearTimeout(hold)
    cancelAnimationFrame(timer)
    isBusy = false
    if (!isLifted) return
    swallowClick(isDown, isTouch)

    const slot = isKept ? to : at
    const moves = shifts(boxes, at, slot)
    Object.assign(moved.style, { transition: motion("translate", "scale", "box-shadow"), scale: "1" })
    moved.dataset.dragging = "drop"
    items.forEach((el, i) => {
      if (el === item && float) float.style.translate = along(boxes[at].start + moves[at] - scrolled() - (axis === "x" ? Number.parseFloat(float.style.left) : Number.parseFloat(float.style.top)))
      else el.style.translate = along(moves[i])
    })
    const key = keyOf(item!)
    const order = moveItem(items.map(keyOf), at, slot)
    const finish = () => {
      clearTimeout(wait)
      settling.delete(list!)
      // First back to the page, so that whatever measures it during the change finds the real places. Nothing is drawn in between.
      // Without a transition, because everything already stands where it will be.
      for (const el of [...items, moved]) Object.assign(el.style, { transition: "none", translate: "", scale: "", willChange: "", zIndex: "", transformOrigin: "", position: "" })
      if (float) Object.assign(float.style, { left: "", top: "", width: "", height: "" })
      delete moved.dataset.dragging
      if (slot !== at && item!.isConnected) keepFocus(() => options!.onDrop(key, order))
      void list!.offsetWidth
      for (const el of [...items, moved]) el.style.transition = ""
      list!.style.cursor = ""
      delete list!.dataset.sorting
    }
    const wait = isStill() || !item!.isConnected ? 0 : window.setTimeout(finish, TIME)
    if (wait) settling.set(list!, finish)
    else finish()
  }

  addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerId !== pointerId) return
      // The release can be missed, such as outside of the window.
      if (!isTouch && !(e.buttons & 1)) return end(false)
      pointer.x = e.clientX
      pointer.y = e.clientY
      if (isLifted) return e.stopPropagation()
      const far = Math.hypot(pointer.x - press.x, pointer.y - press.y)
      // A finger that moves before the item is lifted scrolls.
      if (waits) return far > SLIP ? end(false) : undefined
      if (far < START) return
      // The item follows from where it was pressed.
      const now = { ...pointer }
      Object.assign(pointer, press)
      lift()
      Object.assign(pointer, now)
    },
    on,
  )
  addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerId !== pointerId) return
      // A drawer that did not see the moves would take the whole way for a swipe.
      if (isLifted) e.stopPropagation()
      end(true)
    },
    on,
  )
  addEventListener("pointercancel", (e) => e.pointerId === pointerId && end(false), on)
  // Of the window. Whatever had the focus sends this event too.
  addEventListener("blur", (e) => e.target === window && end(false, true), on)
  for (const name of ["selectstart", "dragstart", "contextmenu"])
    addEventListener(
      name,
      (e) => {
        e.preventDefault()
        e.stopPropagation()
      },
      on,
    )
  // The page must not scroll, and nothing else may follow this finger.
  addEventListener(
    "touchmove",
    (e) => {
      if (!isLifted) return
      if (e.cancelable) e.preventDefault()
      e.stopPropagation()
    },
    { ...on, passive: false },
  )
  addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !isLifted) return
      e.preventDefault()
      e.stopImmediatePropagation()
      end(false, true)
    },
    on,
  )
}

// What had the focus loses it when it goes to another place in the page.
function keepFocus(change: () => void) {
  const active = document.activeElement
  change()
  if (active instanceof HTMLElement && active !== document.activeElement && active.isConnected) active.focus({ preventScroll: true })
}

// The element must be known before a finger comes, or Safari does not let a drag stop the scrolling.
function firm(el: HTMLElement | null) {
  if (!el) return
  const stop = new AbortController()
  el.addEventListener("touchmove", () => {}, { passive: false, signal: stop.signal })
  el.style.setProperty("-webkit-touch-callout", "none")
  el.style.setProperty("-webkit-user-select", "none")
  el.style.setProperty("user-select", "none")
  return () => stop.abort()
}
function firmGrip(el: HTMLElement | null) {
  if (!el) return
  const stop = new AbortController()
  // Holding or swiping what is below it means something else.
  el.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true, signal: stop.signal })
  el.style.setProperty("touch-action", "none")
  return () => stop.abort()
}

// What an item is dragged by, which may be the item itself. A finger has to hold it, because a tap or a swipe may mean something else.
export const sortHandle = { "data-sort-handle": "hold", onPointerDown: startDragSort, ref: firm }
// A handle that is only for dragging. It follows a finger at once.
export const sortGrip = { "data-sort-handle": "grip", onPointerDown: startDragSort, ref: firmGrip }

export type SortableOptions = {
  // A key for every item that is on the page, in order.
  items: string[]
  onReorder: (items: string[]) => void
  // The way that the items lie in: side by side or below each other.
  axis: Axis
  // For screen readers.
  labelOf?: (key: string) => string
  announce?: (label: string, place: number, count: number) => string
}

// Spread `listProps` on the list and `itemProps(key)` on each item, and `sortHandle` or `sortGrip` on a part of it. Put `live` beside the list, for screen readers.
export function useSortable({ items, onReorder, axis, labelOf = (key) => key, announce = (label, place, count) => `${label}, place ${place} of ${count}` }: SortableOptions) {
  const [message, setMessage] = useState("")
  const list = useRef<HTMLElement | null>(null)

  function put(next: string[], key: string) {
    flushSync(() => {
      onReorder(next)
      setMessage(announce(labelOf(key), next.indexOf(key) + 1, next.length))
    })
  }
  const latest = useRef<Options & { glide: (key: string, step: number) => void }>(null!)
  latest.current = {
    axis,
    glide,
    // The list may have changed during the drag, so the item goes before the one that came next.
    onDrop(key, order) {
      const rest = items.filter((k) => k !== key)
      if (rest.length === items.length) return
      const next = order.slice(order.indexOf(key) + 1).find((k) => rest.includes(k))
      put(moveItem(items, items.indexOf(key), next ? rest.indexOf(next) : rest.length), key)
    },
  }
  const ref = useCallback((el: HTMLElement | null) => {
    list.current = el
    if (el) lists.set(el, latest)
  }, [])

  // Without a pointer, everything glides to its new place.
  function move(key: string, step: number) {
    // What was just dropped goes to its place first, which renders again.
    if (list.current) settling.get(list.current)?.()
    latest.current.glide(key, step)
  }
  function glide(key: string, step: number) {
    const from = items.indexOf(key)
    const to = from + step
    const el = list.current
    if (from < 0 || to < 0 || to >= items.length || !el) return
    const before = new Map(sortItems(el).map((item) => [keyOf(item), item.getBoundingClientRect()]))
    // What still glides goes on from where it is now.
    for (const item of sortItems(el)) for (const motion of item.getAnimations()) motion.cancel()
    keepFocus(() => put(moveItem(items, from, to), key))
    const now = sortItems(el)
    now.find((item) => keyOf(item) === key)?.scrollIntoView({ block: "nearest", inline: "nearest" })
    for (const item of now) {
      const old = before.get(keyOf(item))
      const { left, top } = item.getBoundingClientRect()
      const zIndex = keyOf(item) === key ? 1 : 0
      if (old && !isStill() && (old.left !== left || old.top !== top))
        item.animate(
          [
            { translate: `${old.left - left}px ${old.top - top}px`, zIndex },
            { translate: "0px 0px", zIndex },
          ],
          { duration: TIME, easing: EASE },
        )
    }
  }

  const steps: Record<string, number> = axis === "x" ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 }
  return {
    move,
    // At the end of the page, because a window hides everything behind it except for the way to a live region.
    live: createPortal(createElement("p", { "aria-live": "polite", className: "sr-only" }, message), document.body),
    listProps: {
      "data-sort-list": "",
      ref,
      // Before the arrow keys of whatever is in the list.
      onKeyDownCapture(e: KeyboardEvent<HTMLElement>) {
        const target = e.target as Element
        const item = sortItemAt(e.currentTarget, target)
        if (!item || !steps[e.key] || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || target.closest(TEXT)) return
        e.preventDefault()
        e.stopPropagation()
        move(keyOf(item), steps[e.key])
      },
    },
    itemProps: (key: string) => ({ "data-sort-key": key, "aria-keyshortcuts": Object.keys(steps).map((name) => `Control+${name}`).join(" ") }),
  }
}
