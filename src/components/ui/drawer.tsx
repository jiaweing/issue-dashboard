"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Drawer as DrawerPrimitive } from "vaul"

// A drawer opens at about half of the screen. Dragging it up, or typing in it, brings it to nearly the full height.
// The last point must be 1: below it every drag moves the drawer, so its text could never scroll.
// The content is 94dvh high, so 0.61 leaves 55dvh on screen.
const SNAPS = [0.61, 1]

type Sizes = { canGrow: boolean; full: boolean; setFull: (full: boolean) => void }
const DrawerContext = React.createContext<Sizes | null>(null)

type DrawerProps = {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  dismissible?: boolean
  // Off for short menus: they are as high as their content.
  expand?: boolean
  children?: React.ReactNode
}

function Drawer({ expand = true, open, ...props }: DrawerProps) {
  const [snap, setSnap] = React.useState<number | string | null>(SNAPS[0])
  const change = React.useCallback((next: number | string | null) => {
    setSnap((now) => {
      if (now !== next) navigator.vibrate?.(8)
      return next
    })
  }, [])
  // The next visit starts small again.
  React.useEffect(() => {
    if (open !== false) return
    const timer = setTimeout(() => setSnap(SNAPS[0]), 500)
    return () => clearTimeout(timer)
  }, [open])
  const sizes = React.useMemo<Sizes>(
    () => ({ canGrow: expand, full: !expand || snap === 1, setFull: (full) => change(full ? 1 : SNAPS[0]) }),
    [expand, snap, change]
  )
  return (
    <DrawerContext value={sizes}>
      {expand ? (
        <DrawerPrimitive.Root
          data-slot="drawer"
          open={open}
          snapPoints={SNAPS}
          fadeFromIndex={0}
          activeSnapPoint={snap}
          setActiveSnapPoint={change}
          {...props}
        />
      ) : (
        <DrawerPrimitive.Root data-slot="drawer" open={open} {...props} />
      )}
    </DrawerContext>
  )
}

function DrawerTrigger({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

function DrawerClose({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Close>) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

function DrawerOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Overlay>) {
  return (
    <DrawerPrimitive.Overlay
      data-slot="drawer-overlay"
      className={cn("fixed inset-0 z-50 bg-black/50", className)}
      {...props}
    />
  )
}

function DrawerContent({
  className,
  children,
  onFocus,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content>) {
  const { canGrow, full, setFull } = React.use(DrawerContext)!
  return (
    <DrawerPrimitive.Portal>
      <DrawerOverlay />
      <DrawerPrimitive.Content
        data-slot="drawer-content"
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-2xl bg-background outline-none dark:bg-popover",
          canGrow ? "h-[94dvh]" : "max-h-[85dvh]",
          className
        )}
        onFocus={(e) => {
          onFocus?.(e)
          // The keyboard takes half of the screen, so the drawer takes the rest.
          if (!full && e.target.matches("textarea, input:not([type=checkbox], [type=radio])")) setFull(true)
        }}
        {...props}
      >
        <DrawerHandle />
        {children}
      </DrawerPrimitive.Content>
    </DrawerPrimitive.Portal>
  )
}

function DrawerHandle() {
  const { canGrow, full, setFull } = React.use(DrawerContext)!
  const pressedAt = React.useRef(0)
  const bar = <span className="h-1.5 w-10 rounded-full bg-foreground/20" />
  if (!canGrow) return <div className="flex h-7 shrink-0 items-center justify-center">{bar}</div>
  return (
    <button
      type="button"
      data-slot="drawer-handle"
      aria-label={full ? "Make smaller" : "Make taller"}
      aria-expanded={full}
      className="relative mx-auto flex h-7 w-32 shrink-0 items-center justify-center rounded-full outline-none after:absolute after:-inset-y-2 after:inset-x-0 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      onPointerDown={(e) => {
        pressedAt.current = e.clientY
      }}
      onClick={(e) => {
        // The end of a drag is a click too, but not a tap.
        if (e.detail === 0 || Math.abs(e.clientY - pressedAt.current) < 6) setFull(!full)
      }}
    >
      {bar}
    </button>
  )
}

// For the element that scrolls inside a drawer. At half height a drag moves the drawer. At full height
// the text scrolls, and a pull down from its top brings the drawer back.
function useDrawerScroll() {
  const sizes = React.use(DrawerContext)
  const [atTop, setAtTop] = React.useState(true)
  return {
    className: cn(
      "min-h-0 flex-1 overflow-y-auto overscroll-contain",
      sizes && (!sizes.full ? "touch-none" : atTop ? "touch-pan-down" : "touch-pan-y"),
      // The part below the screen must not hide the end of the text.
      sizes?.canGrow && "after:block after:h-(--snap-point-height)"
    ),
    onScroll: (e: React.UIEvent<HTMLElement>) => setAtTop(e.currentTarget.scrollTop <= 0),
  }
}

function DrawerBody({ className, ...props }: React.ComponentProps<"div">) {
  const scroll = useDrawerScroll()
  return <div data-slot="drawer-body" {...props} onScroll={scroll.onScroll} className={cn(scroll.className, className)} />
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn("flex shrink-0 flex-col gap-0.5 px-4 py-2", className)}
      {...props}
    />
  )
}

function DrawerTitle({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn("font-semibold text-foreground", className)}
      {...props}
    />
  )
}

function DrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerBody,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  useDrawerScroll,
}
