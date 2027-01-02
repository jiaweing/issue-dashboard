import { useEffect, useSyncExternalStore } from "react"
import { isSame, merge, type Rule, tidy } from "@/lib/rules"

// The rules of every board, in this browser. The owner of the site's board and who is logged in also have them on the
// server, for their other devices.
const KEPT = "issues-rules"
// `base` is what the server had last, `v` its version and `of` whose rules they are.
type Kept = { rules: Rule[]; of?: string; v?: string; base?: Rule[] }
type All = Record<string, Kept>

function read(): All {
  try {
    const all = JSON.parse(localStorage.getItem(KEPT) ?? "{}")
    return Object.fromEntries(Object.entries<Partial<Kept>>(all && typeof all === "object" ? all : {}).map(([board, k]) => [board, { rules: tidy(k?.rules), ...(k?.of && k.v && { of: String(k.of), v: String(k.v), base: tidy(k.base) }) }]))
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

function put(key: string, kept: Kept) {
  const { [key]: _, ...others } = all
  all = kept.rules.length || kept.v ? { ...others, [key]: kept } : others
  try {
    localStorage.setItem(KEPT, JSON.stringify(all))
  } catch {
    // No room left. They last until this page is closed.
  }
  tellAll()
}
export function changeRules(board: string, change: (rules: Rule[]) => Rule[]) {
  const key = keyOf(board)
  const rules = tidy(change(rulesOf(board)))
  if (isSame(rules, rulesOf(board))) return
  put(key, { ...all[key], rules })
  if (here?.board !== key) return
  clearTimeout(timer)
  timer = window.setTimeout(sync, WAIT_MS)
}
// Somebody logged out.
export function forgetRules() {
  here = null
  all = {}
  localStorage.removeItem(KEPT)
  tellAll()
}

// The other devices

const WAIT_MS = 400
// Somebody who comes back to the page sees what another device changed.
const AGAIN_MS = 15_000
type Here = { board: string; tag: string }
type Answer = { of: string; ok: boolean; v: string; rules: Rule[] }
// The board on screen, when the server keeps its rules.
let here: Here | null = null
let timer = 0
let syncedAt = 0
let busy = false
let again = false

async function ask({ board, tag }: Here, sent?: { v: string; rules: Rule[] }): Promise<Answer | null> {
  const res = await fetch(`/api/rules?board=${encodeURIComponent(board)}`, {
    headers: { "x-login": tag, ...(sent && { "content-type": "application/json" }) },
    signal: AbortSignal.timeout(15_000),
    ...(sent && { method: "PUT", body: JSON.stringify(sent) }),
  })
  // 412: another device was faster, and these are its rules. Everything else means that they stay in this browser.
  if ((!res.ok && res.status !== 412) || !res.headers.get("content-type")?.includes("json")) return null
  const answer = await res.json()
  return { of: String(answer.of), ok: !!answer.ok, v: String(answer.v ?? ""), rules: tidy(answer.rules) }
}
async function exchange(place: Here) {
  let answer = await ask(place)
  for (let tries = 0; answer && tries < 5; tries++) {
    // Somebody logged out, or went to another board. Nothing of the last one is written any more.
    if (here !== place) return
    const { of, v, rules: theirs }: Answer = answer
    const kept: Kept = all[place.board] ?? { rules: [] }
    const rules = tidy(merge(v && kept.of === of ? (kept.base ?? []) : [], kept.rules, theirs))
    if (!isSame({ rules, of, v, base: theirs }, kept)) put(place.board, { rules, of, v, base: theirs })
    if (isSame(rules, theirs)) return
    answer = await ask(place, { v, rules })
    // From here on, what was sent is what both of them know.
    if (answer?.ok && here === place && all[place.board]) put(place.board, { ...all[place.board], of, v: answer.v, base: rules })
  }
}
async function sync() {
  if (busy) return void (again = true)
  busy = true
  syncedAt = Date.now()
  try {
    if (here) await exchange(here)
  } catch {
    // No connection. The next change or the next visit tries again.
  }
  busy = false
  if (!again) return
  again = false
  void sync()
}

// `who` is empty for visitors without a login. Theirs stay in this browser.
export function useRuleSync(board: string, who: string, tag: string) {
  useEffect(() => {
    if (!who) return
    const place = { board: keyOf(board), tag }
    here = place
    void sync()
    const onShow = () => document.visibilityState === "visible" && Date.now() - syncedAt > AGAIN_MS && void sync()
    document.addEventListener("visibilitychange", onShow)
    addEventListener("focus", onShow)
    return () => {
      document.removeEventListener("visibilitychange", onShow)
      removeEventListener("focus", onShow)
      if (here === place) here = null
    }
  }, [board, who, tag])
}
