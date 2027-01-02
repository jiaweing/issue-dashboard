import { type ClipboardEvent, type KeyboardEvent, type MouseEvent, type SyntheticEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"

// A name that is changed where it stands. The text itself becomes editable, so it keeps its font, its lines and its
// place. Nothing in here knows about this app.

const OWN = "data-editable"
const starts = new WeakMap<Element, () => void>()

/** Starts to edit the first name in an element, for a key or a menu. False when there is none that may be changed. */
export function startEditing(inside: Element | null | undefined) {
  const name = inside?.matches(`[${OWN}]`) ? inside : inside?.querySelector(`[${OWN}]`)
  const start = name && starts.get(name)
  start?.()
  return !!start
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim()
const stop = (e: SyntheticEvent) => e.stopPropagation()
/** Milliseconds in which a closing menu or window gives the focus back to somewhere else. */
const SETTLE = 1500
/** Milliseconds and pixels between the two clicks of a double click. */
const DOUBLE = 400
const NEAR = 6

export type EditableProps = {
  value: string
  onSave: (next: string) => void
  /** What the name belongs to, for screen readers. Such as "Title". */
  label: string
  canEdit?: boolean
  /** "double" leaves a single click to whatever the name is part of, such as a card that opens. */
  start?: "click" | "double"
  maxLength?: number
  onEditing?: (isEditing: boolean) => void
  className?: string
}

export function Editable({ value, onSave, label, canEdit = true, start = "click", maxLength = 256, onEditing, className }: EditableProps) {
  const ref = useRef<HTMLSpanElement>(null)
  // The name as it was when the edit began. New data must not replace what is being typed.
  const [before, setBefore] = useState<string | null>(null)
  const isEditing = before !== null
  // Taking away the edit also takes its focus, and that must not save the same name again.
  const isOver = useRef(true)
  const holdUntil = useRef(0)
  const retry = useRef(0)
  const latest = useRef({ begin, onEditing, isEditing })
  latest.current = { begin, onEditing, isEditing }

  function all() {
    const range = document.createRange()
    range.selectNodeContents(ref.current!)
    return range
  }
  function mark(range: Range) {
    const selection = getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }

  // A menu that is still closing takes the focus back, or does not even let it go. Then this tries again.
  function focusSoon(part: Range) {
    clearTimeout(retry.current)
    retry.current = window.setTimeout(() => {
      const name = ref.current
      if (!name || !latest.current.isEditing || document.activeElement === name) return
      name.focus()
      mark(part)
      if (document.activeElement !== name && performance.now() < holdUntil.current) focusSoon(part)
    }, 40)
  }

  /** `kept` is a part that is marked already. `from` tells whether something else may still take the focus. */
  function begin(kept?: Range, isOutside = true) {
    const name = ref.current
    if (!name || !canEdit || isEditing) return
    holdUntil.current = isOutside ? performance.now() + SETTLE : 0
    isOver.current = false
    // At once, so that a phone still shows its keyboard for this tap.
    flushSync(() => setBefore(value))
    name.focus()
    const part = kept ?? all()
    mark(part)
    if (document.activeElement !== name) focusSoon(part)
    latest.current.onEditing?.(true)
  }

  function end(isKept: boolean) {
    if (before === null || isOver.current) return
    isOver.current = true
    holdUntil.current = 0
    const next = tidy(ref.current?.textContent ?? "")
    const hadFocus = document.activeElement === ref.current
    flushSync(() => {
      setBefore(null)
      if (isKept && next && next !== tidy(before)) onSave(next)
    })
    getSelection()?.removeAllRanges()
    latest.current.onEditing?.(false)
    if (!hadFocus) return
    // The keys go on from the card or the title that was renamed.
    const around = ref.current?.closest<HTMLElement>("a, button, [tabindex]")
    if (around) around.focus()
    else ref.current?.blur()
  }

  // What was typed and not saved must not stay on screen.
  useLayoutEffect(() => {
    const name = ref.current
    if (name && !isEditing && name.textContent !== value) name.textContent = value
  })

  useEffect(() => {
    const name = ref.current
    if (!name || !canEdit) return
    starts.set(name, () => latest.current.begin())
    return () => void starts.delete(name)
  }, [canEdit])

  useEffect(() => {
    const name = ref.current
    if (!name || !isEditing) return
    const tooLong = (e: InputEvent) => {
      if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") return e.preventDefault()
      if (!e.inputType.startsWith("insert") || e.isComposing || !e.data) return
      const free = maxLength - (name.textContent ?? "").length + (getSelection()?.toString().length ?? 0)
      if (e.data.length > free) e.preventDefault()
    }
    // A click on something that takes no focus also ends it.
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !name.contains(e.target) && document.activeElement === name) name.blur()
      holdUntil.current = 0
    }
    name.addEventListener("beforeinput", tooLong)
    document.addEventListener("pointerdown", outside, true)
    return () => {
      name.removeEventListener("beforeinput", tooLong)
      document.removeEventListener("pointerdown", outside, true)
    }
  }, [isEditing, maxLength])

  function onBlur() {
    const name = ref.current
    // Another window is in front. The edit goes on afterwards.
    if (!name || document.activeElement === name) return
    if (performance.now() > holdUntil.current) return end(true)
    const selection = getSelection()
    const kept = selection?.rangeCount && name.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : all()
    focusSoon(kept)
  }

  function onClick(e: MouseEvent<HTMLElement>) {
    if (isEditing) {
      // A link around the name must not open.
      e.preventDefault()
      return e.stopPropagation()
    }
    if (!canEdit || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
    if (start === "click") {
      e.stopPropagation()
      const selection = getSelection()
      const part = selection?.rangeCount && !selection.isCollapsed && ref.current?.contains(selection.anchorNode) && ref.current.contains(selection.focusNode) ? selection.getRangeAt(0).cloneRange() : undefined
      return begin(part, false)
    }
    // A finger has "Rename" in the menu of the card, and the title of the open issue.
    if ((e.nativeEvent as PointerEvent).pointerType === "touch") return
    if (e.detail === 2) {
      // The card must not open once more.
      e.preventDefault()
      e.stopPropagation()
      return begin()
    }
    // The first click may open something over the name, and then the second one lands there.
    const { clientX: x, clientY: y } = e
    const waiting = new AbortController()
    const over = () => waiting.abort()
    setTimeout(over, DOUBLE)
    addEventListener(
      "click",
      (next) => {
        if (next === e.nativeEvent) return
        over()
        if (next.target instanceof Element && next.target.closest("[role=dialog]")) return
        if (next.button === 0 && Math.hypot(next.clientX - x, next.clientY - y) < NEAR) latest.current.begin()
      },
      { capture: true, signal: waiting.signal },
    )
  }

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (!isEditing) {
      if (!canEdit || start !== "click" || (e.key !== "Enter" && e.key !== "F2") || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      e.stopPropagation()
      return begin(undefined, false)
    }
    e.stopPropagation()
    // Enter and Escape also end a word of a Japanese or Chinese keyboard.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === "Enter") {
      e.preventDefault()
      end(true)
    } else if (e.key === "Escape") {
      e.preventDefault()
      end(false)
    } else if (e.key === "Tab") end(true)
  }

  function onPaste(e: ClipboardEvent) {
    if (!isEditing) return
    e.preventDefault()
    e.stopPropagation()
    const free = maxLength - (ref.current?.textContent ?? "").length + (getSelection()?.toString().length ?? 0)
    const text = e.clipboardData.getData("text/plain").replace(/\s+/g, " ").slice(0, Math.max(0, free))
    // The only way that keeps the undo of the browser.
    if (text) document.execCommand("insertText", false, text)
  }

  const isButton = canEdit && start === "click" && !isEditing
  return (
    <span
      ref={ref}
      {...{ [OWN]: canEdit ? "" : undefined }}
      // Escape belongs to the edit while it runs.
      data-edit={isEditing ? "" : undefined}
      contentEditable={isEditing ? "plaintext-only" : undefined}
      suppressContentEditableWarning
      spellCheck={isEditing || undefined}
      enterKeyHint={isEditing ? "done" : undefined}
      role={isEditing ? "textbox" : undefined}
      aria-label={isEditing ? label : undefined}
      aria-description={isButton ? "Enter to rename" : undefined}
      tabIndex={isButton ? 0 : undefined}
      className={[className, canEdit && "rounded-sm outline-none", isButton && "cursor-text focus-visible:ring-[3px] focus-visible:ring-ring/50", isEditing && "cursor-text text-clip select-text bg-background ring-[3px] ring-ring/50"].filter(Boolean).join(" ")}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onBlur={isEditing ? onBlur : undefined}
      onPaste={onPaste}
      {...(isEditing && { onTouchStart: stop, onContextMenu: stop, onKeyUp: stop })}
      // A card marks or drags other cards with these. Windows need them, to tell a click inside from one outside.
      {...(isEditing && start === "double" && { onPointerDown: stop, onMouseDown: stop, onDoubleClick: stop })}
    >
      {before ?? value}
    </span>
  )
}
