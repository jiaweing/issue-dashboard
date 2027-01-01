"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import * as ResizablePrimitive from "react-resizable-panels"

function ResizablePanelGroup({
  className,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Group>) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn("flex h-full w-full", className)}
      {...props}
    />
  )
}

function ResizablePanel({
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Panel>) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />
}

function ResizableHandle({
  className,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Separator>) {
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      className={cn(
        "group/handle flex w-4 shrink-0 items-center justify-center outline-none",
        className
      )}
      {...props}
    >
      <ResizableGrip className="group-hover/handle:h-12 group-hover/handle:bg-foreground/40 group-focus-visible/handle:bg-ring group-data-[separator=active]/handle:h-12 group-data-[separator=active]/handle:bg-foreground/60" />
    </ResizablePrimitive.Separator>
  )
}

function ResizableGrip({ className }: { className?: string }) {
  return (
    <span
      data-slot="resizable-grip"
      className={cn(
        "h-8 w-1 rounded-full bg-foreground/15 transition-[height,background-color]",
        className
      )}
    />
  )
}

export { ResizablePanelGroup, ResizablePanel, ResizableHandle, ResizableGrip }
