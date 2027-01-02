import { subscribe, uninstallTable } from "@github/paste-markdown"
import { EyeIcon, PaperclipIcon, PencilIcon, PlusIcon } from "lucide-react"
import { Toolbar } from "radix-ui"
import { type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react"
import { flushSync } from "react-dom"
import getCaretCoordinates from "textarea-caret"
import { Button } from "@/components/ui/button"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { Html } from "@/html"
import { ask, useActions } from "@/lib/actions"
import { type KeyId, keyHint } from "@/lib/keys"
import { useLogin } from "@/lib/login"
import { change, edit, enter, indent, type Kind, pastedTable, type Tool, type Trigger, triggerAt } from "@/lib/markdown-tools"
import { isStroke } from "@/lib/shortcuts"
import { cn } from "@/lib/utils"
import { usePhone } from "@/lib/view"
import { Avatar } from "@/tip"
import { NO_FILES, openInsert, type Person, RowText, SIGNS, TOOLS, useRows } from "@/writing-menu"

// Whose text it will be.
function MyAvatar({ className }: { className?: string }) {
  const { me, picture } = useActions()
  const login = useLogin().me
  return <Avatar login={me} path={picture || (login?.login === me ? login.picture : undefined)} size={24} className={className} />
}

const KEYS: [KeyId & Tool, string][] = [["bold", "Mod+B"], ["italic", "Mod+I"], ["code", "Mod+E"], ["link", "Mod+K"]]
// These give way first when the box is narrow. The menu behind the plus has them all.
const WIDE_ONLY: Tool[] = ["strike", "codeBlock", "numbers", "table", "details"]
const NO_REPOS = new Set<string>()
const nowhere = () => {}

type Props = {
  repo: string
  label: string
  placeholder?: string
  value: string
  onChange: (text: string) => void
  onSend: () => void
  disabled?: boolean
  autoFocus?: boolean
  // Those who are in the issue already.
  people?: Person[]
  className?: string
  fieldClass?: string
}

/** A Markdown text box with the buttons, menus and keys of GitHub. The text is only ever changed where somebody writes. */
export function WritingBox({ repo, label, placeholder, value, onChange, onSend, disabled = false, autoFocus, people = [], className, fieldClass }: Props) {
  const phone = usePhone()
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const look = useRef<HTMLDivElement>(null)
  const [isPreview, setPreview] = useState(false)
  const [hint, setHint] = useState("")
  // `by` is the button that put the sign there.
  const [menu, setMenu] = useState<(Trigger & { at: number; left: number; top: number; height: number; by?: boolean }) | null>(null)
  // Where a menu was closed, so that it does not come back while the same word is typed.
  const closedAt = useRef("")
  const id = useId()
  const place = { repo, people }

  const { rows, loading } = useRows(menu && !phone ? menu.kind : null, menu?.query ?? "", place)
  const isOpen = !!menu && !phone && !disabled && (rows.length > 0 || loading)
  const active = isOpen && rows.length ? Math.min(menu.at, rows.length - 1) : -1

  useEffect(() => {
    if (!field.current) return
    const { unsubscribe } = subscribe(field.current)
    // Its tables bring the HTML around them along, so onTable makes them.
    uninstallTable(field.current)
    return unsubscribe
  }, [])
  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(""), 6_000)
    return () => clearTimeout(timer)
  }, [hint])
  useEffect(() => {
    if (active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" })
  }, [active, id])
  // The keyboard of a phone must not cover the buttons below the text.
  useEffect(() => {
    const screen = window.visualViewport
    if (!phone || !screen) return
    let timer = 0
    const show = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => document.activeElement === field.current && root.current?.scrollIntoView({ block: "nearest" }), 120)
    }
    screen.addEventListener("resize", show)
    return () => {
      clearTimeout(timer)
      screen.removeEventListener("resize", show)
    }
  }, [phone])

  // Looks at what stands before the caret, and opens or closes the menu for it.
  function read(by = false) {
    const el = field.current
    const found = el && document.activeElement === el && el.selectionStart === el.selectionEnd ? (triggerAt(el.value, el.selectionStart) ?? (by && el.value[el.selectionStart - 1] === ":" ? { kind: "emoji" as const, from: el.selectionStart - 1, to: el.selectionStart, query: "" } : null)) : null
    const key = found ? `${found.kind} ${found.from}` : ""
    if (!found || key !== closedAt.current) closedAt.current = ""
    if (!el || !found || closedAt.current) return setMenu(null)
    if (phone) return readOnPhone(el, found, key)
    setMenu((now) => {
      const same = now && now.kind === found.kind && now.from === found.from
      const spot = same ? now : getCaretCoordinates(el, found.from)
      return { ...found, left: spot.left, top: same ? now.top : spot.top - el.scrollTop, height: spot.height, at: same && now.query === found.query ? now.at : found.kind === "language" && !found.query ? -1 : 0, by: by || (same ? now.by : false) }
    })
  }
  // A drawer covers the text, so it comes only when that is surely what is wanted.
  function readOnPhone(el: HTMLTextAreaElement, found: Trigger, key: string) {
    const { kind, from, to, query } = found
    const isSure = kind === "people" || (kind === "refs" && /\p{L}/u.test(query)) || (kind === "emoji" && query.length > 2) || (kind === "tools" && /(^|\n)$/.test(el.value.slice(0, from)))
    if (!isSure) return
    closedAt.current = key
    openInsert({ kind, query, place, onPick: (picked) => put(kind, picked, from, to) })
  }
  function closeMenu() {
    const el = field.current
    if (!menu || !el) return
    // A sign that only a button put there goes again.
    if (menu.by && !menu.query) change(el, { from: menu.from, to: menu.to, text: "", select: [menu.from, menu.from] })
    else closedAt.current = `${menu.kind} ${menu.from}`
    setMenu(null)
  }

  function put(kind: Kind, picked: string, from: number, to: number) {
    const el = field.current
    if (!el) return
    setMenu(null)
    if (kind === "tools") {
      if (from !== to) change(el, { from, to, text: "", select: [from, from] })
      else el.focus()
      return use(picked as Tool)
    }
    if (kind === "language") {
      const below = from + picked.length + 1
      // With the end of the block there already, the code comes next.
      const isBlock = /^\n(?:.*\n)*? {0,3}`{3,}[ \t]*(?:\n|$)/.test(el.value.slice(to))
      change(el, { from, to, text: picked, select: isBlock ? [below, below] : [from + picked.length, from + picked.length] })
    } else {
      // A name or number in the middle of a word would not be one.
      const lead = from === to && /\S/.test(el.value[from - 1] ?? "") ? " " : ""
      const text = `${lead}${kind === "people" ? "@" : kind === "refs" ? "#" : ""}${picked} `
      change(el, { from, to, text, select: [from + text.length, from + text.length] })
    }
    closedAt.current = `${kind} ${from}`
    setMenu(null)
  }
  function use(tool: Tool) {
    const el = field.current
    if (!el || disabled) return
    change(el, edit(tool, el))
    if (tool !== "codeBlock" || !phone) return read()
    const at = el.selectionStart
    openInsert({ kind: "language", query: "", place, onPick: (picked) => put("language", picked, at, at) })
  }
  function open(kind: Kind, sign: string) {
    const el = field.current
    if (!el || disabled) return
    const { selectionStart: from, selectionEnd: to } = el
    if (phone) return openInsert({ kind, query: "", place, onPick: (picked) => put(kind, picked, kind === "tools" ? 0 : from, kind === "tools" ? 0 : to), onFile: kind === "tools" ? () => setHint(NO_FILES) : undefined })
    el.focus()
    const lead = /\S/.test(el.value[from - 1] ?? "") ? " " : ""
    change(el, { from, to: from, text: lead + sign, select: [from + lead.length + 1, from + lead.length + 1] })
    closedAt.current = ""
    read(true)
  }
  function flip(to = !isPreview) {
    flushSync(() => {
      setMenu(null)
      setPreview(to)
    })
    if (to) look.current?.focus()
    else field.current?.focus()
  }

  function onKeys(e: KeyboardEvent) {
    const key = e.nativeEvent
    if (key.isComposing || key.keyCode === 229) return
    const take = (run: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      run()
    }
    if (isStroke(key, "Mod+Enter")) return take(onSend)
    if (isStroke(key, "Mod+Shift+P")) return take(() => flip())
    if (e.key === "Escape" && isPreview) return take(() => flip(false))
  }
  function onFieldKeys(e: KeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget
    const key = e.nativeEvent
    if (key.isComposing || key.keyCode === 229) return
    const take = (run: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      run()
    }
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey
    if (menu && isOpen && plain) {
      if (e.key === "Escape") return take(closeMenu)
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0
      if (step && rows.length) return take(() => setMenu({ ...menu, at: (active < 0 && step < 0 ? rows.length - 1 : active + step + rows.length) % rows.length }))
      // A language that is typed in full needs no choice.
      const isDone = menu.kind === "language" && rows[active]?.id === menu.query
      if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && active >= 0 && !isDone) return take(() => put(menu.kind, rows[active].id, menu.from, menu.to))
    }
    for (const [tool, keys] of KEYS) if (isStroke(key, keys)) return take(() => use(tool))
    if (e.key === "Enter" && plain && !e.shiftKey && el.selectionStart === el.selectionEnd) {
      const next = enter(el.value, el.selectionStart)
      if (next) take(() => change(el, next))
    } else if (e.key === "Tab" && plain) {
      const next = indent(el.value, el.selectionStart, el.selectionEnd, e.shiftKey)
      if (next) take(() => change(el, next))
    }
  }
  function onTable(e: ClipboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget
    const made = pastedTable(e.clipboardData.getData("text/html"), el.value, el.selectionStart, el.selectionEnd)
    if (!made) return
    e.preventDefault()
    e.stopPropagation()
    change(el, made)
  }
  // GitHub has no address where an app may send a file.
  function onFiles(e: ClipboardEvent | DragEvent, data: DataTransfer) {
    if (!data.files.length || data.types.includes("text/plain")) return
    e.preventDefault()
    setHint(NO_FILES)
  }

  const size = phone ? "size-11" : "size-8"
  const tool = (text: string, icon: ReactNode, onClick: () => void, { hint, className, pressed }: { hint?: KeyId; className?: string; pressed?: boolean } = {}) => (
    <Toolbar.Button key={text} asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn(size, "text-muted-foreground hover:text-foreground", className)}
        aria-label={text}
        aria-pressed={pressed}
        data-tip={text}
        {...(hint && keyHint(hint))}
        disabled={disabled}
        // The caret stays where it is.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
      >
        {icon}
      </Button>
    </Toolbar.Button>
  )
  return (
    <div
      ref={root}
      data-writing=""
      data-preview={isPreview ? "" : undefined}
      className={cn("@container relative min-w-0 rounded-md bg-secondary transition-[color,box-shadow] has-[textarea:focus-visible]:ring-[3px] has-[textarea:focus-visible]:ring-ring/50", className)}
      onKeyDown={onKeys}
    >
      <Popover open={isOpen}>
        <PopoverAnchor asChild>
          <span aria-hidden className="pointer-events-none absolute w-px" style={menu ? { left: menu.left, top: menu.top, height: menu.height } : { left: 0, top: 0 }} />
        </PopoverAnchor>
        {menu && (
          <PopoverContent
            role="listbox"
            id={`${id}-list`}
            aria-label="Suggestions"
            align="start"
            collisionPadding={8}
            className="max-h-[min(18rem,var(--radix-popover-content-available-height))] w-72 overflow-y-auto overscroll-contain p-1"
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            // A window lets nothing outside of it scroll.
            onWheel={(e) => e.stopPropagation()}
          >
            {rows.map((row, n) => (
              <div
                key={row.id}
                id={`${id}-${n}`}
                role="option"
                aria-selected={n === active}
                className="flex h-8 cursor-default items-center gap-2 rounded-sm px-2 text-sm select-none aria-selected:bg-accent [&_svg]:shrink-0 [&_svg:not([class*=text-])]:text-muted-foreground"
                onPointerMove={() => n !== active && setMenu({ ...menu, at: n })}
                onClick={() => put(menu.kind, row.id, menu.from, menu.to)}
              >
                <RowText row={row} />
              </div>
            ))}
            {!rows.length && <p className="px-2 py-1.5 text-sm text-muted-foreground">Loading</p>}
          </PopoverContent>
        )}
      </Popover>
      <textarea
        ref={field}
        data-slot="textarea"
        aria-label={label}
        placeholder={placeholder}
        maxLength={65_000}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-autocomplete="list"
        aria-controls={isOpen ? `${id}-list` : undefined}
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        // Stays in place behind the preview, with its caret and its undo.
        tabIndex={isPreview ? -1 : undefined}
        className={cn("block field-sizing-content max-h-[50dvh] min-h-20 w-full min-w-0 resize-none bg-transparent px-3 py-2 text-base outline-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground disabled:opacity-50 md:text-sm", fieldClass, isPreview && "sr-only")}
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          read()
        }}
        onSelect={() => read()}
        onFocus={() => isPreview && setPreview(false)}
        onBlur={() => setMenu(null)}
        onScroll={(e) => {
          const { scrollTop } = e.currentTarget
          if (menu) setMenu({ ...menu, top: getCaretCoordinates(e.currentTarget, menu.from).top - scrollTop })
        }}
        onKeyDown={onFieldKeys}
        // Before the listeners of paste-markdown.
        onPasteCapture={onTable}
        onPaste={(e) => onFiles(e, e.clipboardData)}
        onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
        onDrop={(e) => onFiles(e, e.dataTransfer)}
      />
      {isPreview && (
        <div ref={look} tabIndex={-1} role="region" aria-label="Preview" className={cn("max-h-[50dvh] min-h-20 overflow-y-auto overscroll-contain px-3 py-2 outline-none", fieldClass)}>
          <Preview repo={repo} text={value} />
        </div>
      )}
      {hint && (
        <p role="status" className="px-3 py-1 text-xs text-pretty text-muted-foreground">
          {hint}
        </p>
      )}
      <Toolbar.Root aria-label="Format" className="flex flex-wrap items-center px-1 pb-1">
        <MyAvatar className="mr-1 ml-2" />
        {!isPreview && (
          <>
            {tool("Insert", <PlusIcon />, () => open("tools", "/"), { hint: "insert", className: phone ? undefined : "@min-[39rem]:hidden" })}
            {!phone && TOOLS.map((t) => tool(t.text, <t.icon />, () => use(t.id), { hint: t.key, className: WIDE_ONLY.includes(t.id) ? "hidden @min-[39rem]:inline-flex" : undefined }))}
            {SIGNS.map((s) => tool(s.text, <s.icon />, () => open(s.kind, s.sign), { hint: s.key, className: phone ? undefined : "hidden @min-[39rem]:inline-flex" }))}
            {!phone && tool(NO_FILES, <PaperclipIcon />, () => setHint(NO_FILES), { className: "hidden opacity-50 @min-[39rem]:inline-flex" })}
          </>
        )}
        <span className="flex-1" />
        {tool(isPreview ? "Write" : "Preview", isPreview ? <PencilIcon /> : <EyeIcon />, () => flip(), { hint: "preview", pressed: isPreview })}
      </Toolbar.Root>
    </div>
  )
}

function Preview({ repo, text }: { repo: string; text: string }) {
  const [shown, setShown] = useState<{ html?: string; failed?: string } | null>(null)
  const [tries, setTries] = useState(0)
  const isEmpty = !text.trim()
  useEffect(() => {
    if (isEmpty) return
    let stopped = false
    setShown(null)
    ask({ what: "preview", repo, text }).then(
      ({ html }) => !stopped && setShown({ html }),
      (e) => !stopped && setShown({ failed: (e as Error).message }),
    )
    return () => {
      stopped = true
    }
  }, [repo, text, tries])
  if (isEmpty) return <p className="text-sm text-muted-foreground">Nothing to preview.</p>
  if (!shown) return <p className="animate-pulse text-sm text-muted-foreground">Loading</p>
  if (shown.html === undefined)
    return (
      <div className="space-y-2 text-sm text-muted-foreground">
        <p>{shown.failed}</p>
        <Button variant="ghost" className="-ml-3 max-md:h-11" onClick={() => setTries((n) => n + 1)}>
          Try again
        </Button>
      </div>
    )
  return <Html html={shown.html} repos={NO_REPOS} onOpen={nowhere} />
}
