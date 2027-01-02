import { useSyncExternalStore } from "react"
import { isSame, type Rule, tidy } from "@/lib/rules"

// The rules of every board, in this browser.
const KEPT = "issues-rules"
type Kept = { rules: Rule[] }
type All = Record<string, Kept>

function read(): All {
  try {
    const all = JSON.parse(localStorage.getItem(KEPT) ?? "{}")
    return Object.fromEntries(Object.entries<Partial<Kept>>(all && typeof all === "object" ? all : {}).map(([board, k]) => [board, { rules: tidy(k?.rules) }]))
  } catch {
    return {}
  }
}
let all = read()
const listeners = new Set<() => void>()
const tellAll = () => {
  for (const tell of listeners) tell()
}
const listen = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}
// Another tab changed them, or somebody logged out there.
addEventListener("storage", (e) => {
  if (e.key !== KEPT && e.key !== null) return
  all = read()
  tellAll()
})

const keyOf = (board: string) => board.toLowerCase()
const NONE: Rule[] = []
export const rulesOf = (board: string) => all[keyOf(board)]?.rules ?? NONE
export const useRules = (board: string) => useSyncExternalStore(listen, () => rulesOf(board))

export function changeRules(board: string, change: (rules: Rule[]) => Rule[]) {
  const rules = tidy(change(rulesOf(board)))
  if (isSame(rules, rulesOf(board))) return
  const key = keyOf(board)
  const { [key]: _, ...others } = all
  all = rules.length ? { ...others, [key]: { rules } } : others
  try {
    localStorage.setItem(KEPT, JSON.stringify(all))
  } catch {
    // No room left. They last until this page is closed.
  }
  tellAll()
}
