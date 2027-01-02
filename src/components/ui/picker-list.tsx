"use client"

import { PinIcon, PinOffIcon, XIcon } from "lucide-react"
import * as React from "react"
import { Button } from "@/components/ui/button"
import { CommandGroup } from "@/components/ui/command"
import { find, type Found, type Mark, type Words } from "@/lib/find"
import type { List, Memory } from "@/lib/recent"
import { cn } from "@/lib/utils"

// The parts of a list that remembers: what was picked last, what is pinned, and then the others in groups.

const SHOWN = 5

export type Section<T> = { id: string; heading?: string; rows: Found<T>[] }
type Options<T> = {
  all: readonly T[]
  text: string
  idOf: (one: T) => string
  wordsOf: (one: T) => Words
  /** The heading above it. Without one it comes after the groups. */
  groupOf?: (one: T) => string
  recent?: string[]
  pinned?: string[]
  /** Which of two equal hits comes first, after the one that was used last. */
  tie?: (a: T, b: T) => number
}

/** While somebody searches there is one section, with the best hit first. */
export function sectionsOf<T>({ all, text, idOf, wordsOf, groupOf = () => "", recent = [], pinned = [], tie }: Options<T>): Section<T>[] {
  const isKnown = new Map(all.map((one) => [idOf(one), one]))
  if (text.trim()) {
    const order = (one: T) => (recent.includes(idOf(one)) ? recent.indexOf(idOf(one)) : recent.length)
    return [{ id: "found", rows: find(all, text, wordsOf, (a, b) => order(a) - order(b) || (tie?.(a, b) ?? 0)) }]
  }
  const pick = (ids: string[]) => ids.flatMap((id) => (isKnown.has(id) ? [isKnown.get(id)!] : []))
  const onTop = { pinned: pick(pinned), recent: pick(recent.filter((id) => !pinned.includes(id))).slice(0, SHOWN) }
  const taken = new Set([...onTop.pinned, ...onTop.recent].map(idOf))
  const groups = new Map<string, T[]>()
  for (const one of all) if (!taken.has(idOf(one))) groups.set(groupOf(one), [...(groups.get(groupOf(one)) ?? []), one])
  const sorted = [...groups].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b))
  const isPlain = !taken.size && sorted.length < 2
  const plain = (rows: T[]) => rows.map((one) => ({ one, at: 0, marks: [] }))
  return [
    { id: "recent", heading: "Recent", rows: plain(onTop.recent) },
    { id: "pinned", heading: "Pinned", rows: plain(onTop.pinned) },
    ...sorted.map(([group, rows]) => ({ id: `group ${group}`, heading: isPlain ? undefined : group || "Others", rows: plain(rows) })),
  ].filter((s) => s.rows.length)
}

/** What a list of this name knows. A row stays where it is while the list is open, also after it was picked. */
export function useMemory(memory: Memory, name: string) {
  const list: List = React.useSyncExternalStore(memory.listen, () => memory.listOf(name))
  const [first] = React.useState(() => list.recent.map((k) => k.id))
  const now = list.recent.map((k) => k.id)
  return { recent: first.filter((id) => now.includes(id)), pinned: list.pinned.map((k) => k.id) }
}

/** A group of rows with its name, and a button that forgets all of it. */
export function PickerSection({ heading, onClear, className, children, ...props }: React.ComponentProps<typeof CommandGroup> & { onClear?: () => void }) {
  return (
    <div className="relative">
      <CommandGroup heading={heading} className={className} {...props}>
        {children}
      </CommandGroup>
      {onClear && (
        <Button variant="ghost" size="sm" className="absolute top-1 right-1 h-7 px-2 text-xs text-muted-foreground after:absolute after:-inset-2 md:after:hidden" aria-label={`Clear ${String(heading).toLowerCase()}`} onMouseDown={(e) => e.preventDefault()} onClick={onClear}>
          Clear
        </Button>
      )}
    </div>
  )
}

/** The text with the letters that fit to the search. */
export function Marked({ text, marks }: { text: string; marks: Mark[] }) {
  if (!marks.length) return text
  return marks.map(([from, to], i) => (
    <React.Fragment key={from}>
      {text.slice(i ? marks[i - 1][1] : 0, from)}
      <mark className="rounded-[3px] bg-foreground/15 text-inherit">{text.slice(from, to)}</mark>
      {i === marks.length - 1 && text.slice(to)}
    </React.Fragment>
  ))
}

/** A button at the end of a row. With a mouse it is there for the row under it and the active row, on phones always. */
export function RowButton({ always, className, onClick, ...props }: Omit<React.ComponentProps<typeof Button>, "onClick"> & { always?: boolean; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      tabIndex={-1}
      className={cn("-my-1.5 size-7 shrink-0 text-muted-foreground max-md:size-11 max-md:last:-mr-2", !always && "md:hidden md:in-data-[selected=true]:inline-flex", className)}
      // The search keeps the focus.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      {...props}
    />
  )
}
export const PinButton = ({ name, pinned, onClick, ...props }: { name: string; pinned: boolean; onClick: () => void } & Omit<React.ComponentProps<typeof RowButton>, "onClick" | "name">) => (
  <RowButton aria-label={`${pinned ? "Unpin" : "Pin"} ${name}`} data-tip={pinned ? "Unpin" : "Pin"} onClick={onClick} {...props}>
    {pinned ? <PinOffIcon /> : <PinIcon />}
  </RowButton>
)
export const ForgetButton = ({ name, onClick, ...props }: { name: string; onClick: () => void } & Omit<React.ComponentProps<typeof RowButton>, "onClick" | "name">) => (
  <RowButton aria-label={`Remove ${name} from recent`} data-tip="Remove from recent" onClick={onClick} {...props}>
    <XIcon />
  </RowButton>
)
