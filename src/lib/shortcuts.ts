// Keyboard shortcuts from one list, which also feeds the tooltips, the menus and the list of all keys.
// Nothing in here knows about this app.

export type Shortcut = {
  text: string
  group: string
  /** Each one does the same. "Mod+K" is ⌘ K on a Mac and Ctrl K elsewhere, "G U" is one key after the other. */
  keys: readonly string[]
  /** Other words to find it by. */
  words?: string
  /** Goes on while the key is held. */
  repeats?: boolean
  /** Also works while a text is being typed. */
  whileTyping?: boolean
  /** The browser or a part of the page listens to it. Here it is only in the list. */
  isElsewhere?: boolean
}

const mac = /Mac|iPhone|iPad|iPod/.test(globalThis.navigator?.platform ?? "")
/** Milliseconds between the two keys of a sequence. */
const PAUSE = 1_500

type Stroke = { key: string; mod: boolean; shift: boolean; alt: boolean }
function strokeOf(text: string): Stroke {
  const parts = text.toLowerCase().split("+")
  return { key: parts.at(-1)!, mod: parts.includes("mod"), shift: parts.includes("shift"), alt: parts.includes("alt") }
}

function keyOf(e: KeyboardEvent) {
  if (e.key === " ") return "space"
  // A keyboard with another alphabet has the letters in the same places.
  const letter = e.key.length === 1 && e.key > "\x7f" && /^Key([A-Z])$/.exec(e.code)
  return (letter ? letter[1] : e.key).toLowerCase()
}

/** Whether the keys that were just pressed are this one. */
export function isStroke(e: KeyboardEvent, text: string) {
  const { key, mod, shift, alt } = strokeOf(text)
  if (keyOf(e) !== key || e.altKey !== alt) return false
  if ((mac ? e.metaKey : e.ctrlKey) !== mod || (mac ? e.ctrlKey : e.metaKey)) return false
  // Whether a sign such as ? needs Shift depends on the keyboard.
  const isSign = key.length === 1 && !/[a-z0-9]/.test(key)
  return isSign || e.shiftKey === shift
}

const TEXT = "input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=range]), textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox]"
export const isTyping = (target: EventTarget | null) => target instanceof Element && !!target.closest(TEXT)

/**
 * Calls `run` with the name of the shortcut. It returns false when there is nothing to do, and then the key stays
 * with the browser. A key that something else has used already does nothing here.
 */
export function listenToKeys<Id extends string>(list: Readonly<Record<Id, Shortcut>>, run: (id: Id, e: KeyboardEvent) => boolean | void) {
  const all = (Object.keys(list) as Id[]).filter((id) => !list[id].isElsewhere).flatMap((id) => list[id].keys.map((keys) => ({ id, strokes: keys.split(" ") })))
  let first = ""
  let timer = 0
  const forget = () => {
    clearTimeout(timer)
    first = ""
  }
  function onKey(e: KeyboardEvent) {
    if (/^(Shift|Control|Alt|AltGraph|Meta|CapsLock)$/.test(e.key)) return
    const before = first
    forget()
    // Enter and the letters of a Japanese or Chinese keyboard belong to the word.
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
    const typing = isTyping(e.target)
    const found = (before && all.find((s) => s.strokes.length === 2 && s.strokes[0] === before && isStroke(e, s.strokes[1]))) || all.find((s) => s.strokes.length === 1 && isStroke(e, s.strokes[0]))
    if (found) {
      if (typing && !list[found.id].whileTyping) return
      if (e.repeat && !list[found.id].repeats) return e.preventDefault()
      if (run(found.id, e) !== false) e.preventDefault()
      return
    }
    const start = !typing && !e.repeat && all.find((s) => s.strokes.length === 2 && isStroke(e, s.strokes[0]))
    if (!start) return
    first = start.strokes[0]
    timer = window.setTimeout(forget, PAUSE)
  }
  addEventListener("keydown", onKey)
  return () => {
    forget()
    removeEventListener("keydown", onKey)
  }
}

const NAMES: Record<string, string> = {
  mod: mac ? "⌘" : "Ctrl",
  shift: mac ? "⇧" : "Shift",
  alt: mac ? "⌥" : "Alt",
  escape: "Esc",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
}
const capital = (part: string) => part[0].toUpperCase() + part.slice(1)

/** What is on the keys: a list for each key of a sequence. */
export const capsOf = (keys: string) => keys.split(" ").map((stroke) => stroke.split("+").map((part) => NAMES[part.toLowerCase()] ?? capital(part)))
/** The same in one line, such as "Ctrl K" or "G then U". */
export const textOfKeys = (keys: string) =>
  capsOf(keys)
    .map((caps) => caps.join(" "))
    .join(" then ")
/** For `aria-keyshortcuts`, which knows no sequences. */
export const ariaOfKeys = (keys: readonly string[]) =>
  keys
    .filter((k) => !k.includes(" "))
    .map((k) => k.replace("Mod", mac ? "Meta" : "Control"))
    .join(" ") || undefined

/** Whether every word is in the text, the group, the keys or the other words of a shortcut. */
export function isFound({ text, group, keys, words = "" }: Shortcut, query: string) {
  const all = [text, group, words, ...keys.flatMap((k) => [k, textOfKeys(k)])].join(" ").toLowerCase()
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word))
}
