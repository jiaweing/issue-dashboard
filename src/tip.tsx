import { createContext, useContext, useEffect, useState } from "react"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { type Issue, ownerOf } from "@/lib/issues"
import { cn } from "@/lib/utils"

const clock = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

// One tooltip for the whole page, so hundreds of rows cost nothing. An element asks for it with
// `data-tip` (a text) or `data-time` (a date), and `data-keys` adds its shortcut.
export function Tips() {
  const [tip, setTip] = useState<{ text: string; keys?: string; rect: DOMRect } | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let over: HTMLElement | null = null
    let timer = 0
    let isOpen = false
    let hiddenAt = 0
    const hide = () => {
      clearTimeout(timer)
      if (isOpen) hiddenAt = Date.now()
      isOpen = false
      setOpen(false)
    }
    const show = (el: HTMLElement | null) => {
      if (el === over) return
      hide()
      over = el
      if (!el) return
      const wait = Date.now() - hiddenAt < 300 ? 60 : 500
      timer = window.setTimeout(() => {
        const { tip: text, time, keys } = el.dataset
        if (!el.isConnected || !(text || time)) return
        setTip({ text: text || clock.format(new Date(time!)), keys, rect: el.getBoundingClientRect() })
        isOpen = true
        setOpen(true)
      }, wait)
    }
    const owner = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip], [data-time]") : null)
    const onOver = (e: PointerEvent) => e.pointerType !== "touch" && show(owner(e))
    const onFocus = (e: FocusEvent) => (e.target as Element).matches(":focus-visible[data-tip]") && show(owner(e))
    const gone = () => {
      hide()
      over = null
    }
    const stop = new AbortController()
    const on = { capture: true, passive: true, signal: stop.signal }
    document.addEventListener("pointerover", onOver, on)
    document.addEventListener("focusin", onFocus, on)
    document.addEventListener("focusout", gone, on)
    document.addEventListener("scroll", gone, on)
    document.documentElement.addEventListener("pointerleave", gone, { signal: stop.signal })
    // A pressed button has done its job, so its tooltip stays away until the next visit.
    document.addEventListener("pointerdown", hide, on)
    document.addEventListener("keydown", hide, on)
    return () => {
      stop.abort()
      clearTimeout(timer)
    }
  }, [])

  return (
    <TooltipProvider>
      <Tooltip open={open && !!tip} onOpenChange={(o) => !o && setOpen(false)}>
        <TooltipTrigger asChild>
          <span aria-hidden className="pointer-events-none fixed" style={tip ? { left: tip.rect.left, top: tip.rect.top, width: tip.rect.width, height: tip.rect.height } : { left: 0, top: 0 }} />
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4} collisionPadding={8} className="pointer-events-none max-w-72 whitespace-pre-line">
          {tip?.text} {tip?.keys && <Kbd className="ml-1">{tip.keys}</Kbd>}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

export function Avatar({ login, path, size = 20, className }: { login: string | undefined; path: string | undefined; size?: number; className?: string }) {
  const look = cn("shrink-0 rounded-full bg-foreground/10", className)
  if (!path)
    return (
      <span aria-hidden className={cn(look, "inline-flex items-center justify-center font-medium text-muted-foreground uppercase")} style={{ width: size, height: size, fontSize: size * 0.45 }}>
        {login?.[0]}
      </span>
    )
  return <img src={`https://avatars.githubusercontent.com/${path}?s=${Math.max(64, size * 2)}`} alt={login} crossOrigin="anonymous" loading="lazy" decoding="async" className={look} style={{ width: size, height: size }} />
}

// The organizations and accounts of the repos on this board, with the address of their pictures.
export const Owners = createContext<ReadonlyMap<string, string>>(new Map())

// How many open issues each repo has. Of two that are found as well, the one with more comes first.
export const OpenCounts = createContext<ReadonlyMap<string, number>>(new Map())

// The organization or account that a repo belongs to. By the name alone GitHub finds only some of the pictures.
export function Owner({ repo, size, className }: { repo: string; size?: number; className?: string }) {
  const name = ownerOf(repo)
  return <Avatar login={name} path={useContext(Owners).get(name) ?? name} size={size} className={className} />
}

// Where the issue belongs, with its state on the corner of the picture.
export function Belongs({ issue, size = 24 }: { issue: Issue; size?: number }) {
  const isOpen = issue.state === "OPEN"
  return (
    <span className="relative flex shrink-0" data-tip={`${issue.repo}\n${isOpen ? "Open" : "Closed"}${issue.by ? `, opened by ${issue.by}` : ""}`}>
      <Owner repo={issue.repo} size={size} className="cut-corner" />
      <span className={cn("absolute right-0 bottom-0 size-2 rounded-full", isOpen ? "bg-open" : "bg-closed")} />
    </span>
  )
}
