import { useEffect } from "react"

// Going through the cards with the keyboard. The card with the focus is the one that the keys act on.

const LIST = "[data-list]"
const CARD = "[data-key]"
// The last card with the focus. `isHeld` while nothing else on the page was chosen since.
let last: { el: HTMLElement; panel: string; key: string; at: number; isHeld: boolean } | null = null

// Windows make the page behind them inert for a while, the neighbour of a page on a phone always is.
const listsNow = () => [...document.querySelectorAll<HTMLElement>(LIST)].filter((list) => !list.closest("[inert]"))
const cardsIn = (list: Element) => [...list.querySelectorAll<HTMLElement>(CARD)]
const listOf = (card: Element) => card.closest<HTMLElement>(LIST)

export const focusedCard = () => document.activeElement?.closest<HTMLElement>(`${LIST} ${CARD}`) ?? null

export function focusCard(card: HTMLElement | null | undefined) {
  if (!card) return false
  card.focus({ preventScroll: true })
  card.scrollIntoView({ block: "nearest", inline: "nearest" })
  return true
}

// The same card, or the one that took its place.
function lastCard() {
  if (!last) return null
  if (last.el.isConnected) return last.el
  const { panel, key, at } = last
  const list = listsNow().find((l) => l.dataset.panel === panel)
  const cards = list ? cardsIn(list) : []
  return cards.find((c) => c.dataset.key === key) ?? cards[Math.min(at, cards.length - 1)] ?? null
}

const topOf = (list: HTMLElement) => Math.max(0, list.parentElement?.getBoundingClientRect().top ?? 0)
const firstIn = (list: HTMLElement | undefined) => (list ? (cardsIn(list).find((c) => c.getBoundingClientRect().top >= topOf(list)) ?? cardsIn(list)[0]) : undefined)

export function stepCard(by: 1 | -1) {
  const card = focusedCard()
  if (!card) return focusCard(lastCard() ?? firstIn(document.querySelector<HTMLElement>(`${LIST}:hover`) ?? listsNow()[0]))
  const list = listOf(card)!
  const at = cardsIn(list).indexOf(card) + by
  if (focusCard(cardsIn(list)[at])) return true
  // The rest of a long list comes with a press on its button.
  const more = by > 0 && list.parentElement?.querySelector<HTMLElement>("[data-more]")
  if (!more) return true
  more.click()
  requestAnimationFrame(() => focusCard(cardsIn(list)[at]))
  return true
}

// To the card at the same height in the next panel that has any.
export function stepPanel(by: 1 | -1) {
  const lists = listsNow()
  const card = focusedCard() ?? lastCard()
  if (!card) return focusCard(firstIn(by > 0 ? lists[0] : lists.at(-1)))
  const top = card.getBoundingClientRect().top
  const far = (c: HTMLElement) => Math.abs(c.getBoundingClientRect().top - top)
  const to = lists[lists.indexOf(listOf(card)!) + by]
  return focusCard(to && cardsIn(to).reduce((best, c) => (far(c) < far(best) ? c : best)))
}

export const focusPanel = (panel: string) => focusCard(firstIn(listsNow().find((l) => l.dataset.panel === panel)))
export const focusKey = (panel: string, key: string) => {
  const list = [...document.querySelectorAll<HTMLElement>(LIST)].find((l) => l.dataset.panel === panel)
  return !!list && focusCard(cardsIn(list).find((c) => c.dataset.key === key))
}

const WINDOW = "[role=dialog], [role=alertdialog], [role=menu]"

const hasLostFocus = () => last?.isHeld && (!document.activeElement || document.activeElement === document.body) && !document.querySelector(WINDOW)

// New data or a change can take away the card with the focus. Then the focus goes to the card in its place.
function restore() {
  if (hasLostFocus() && !last!.el.isConnected) focusCard(lastCard())
}
// A window that a key opened has no button to give the focus back to.
function restoreAfterWindow() {
  if (!hasLostFocus()) return
  if (last!.el.isConnected) last!.el.focus({ preventScroll: true })
  else focusCard(lastCard())
}
const isWindow = (node: Node) => node instanceof Element && (node.matches(WINDOW) || !!node.querySelector(WINDOW))

// Call it in the part that draws the lists.
export function useCardFocus() {
  useEffect(restore)
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const card = focusedCard()
      if (card) {
        const list = listOf(card)!
        last = { el: card, panel: list.dataset.panel ?? "", key: card.dataset.key!, at: cardsIn(list).indexOf(card), isHeld: true }
      } else if (last && !(e.target as Element).closest(WINDOW)) last.isHeld = false
    }
    const onPress = (e: PointerEvent) => {
      if (last && e.target instanceof Element && !e.target.closest(`${WINDOW}, ${CARD}`)) last.isHeld = false
    }
    // A window gives the focus back after it is gone, to a card that may be gone too.
    const windows = new MutationObserver((changes) => {
      if (changes.some((c) => [...c.removedNodes].some(isWindow))) setTimeout(restoreAfterWindow, 20)
    })
    windows.observe(document.body, { childList: true })
    const stop = new AbortController()
    document.addEventListener("focusin", onFocus, { signal: stop.signal })
    document.addEventListener("pointerdown", onPress, { capture: true, passive: true, signal: stop.signal })
    return () => {
      windows.disconnect()
      stop.abort()
    }
  }, [])
}
