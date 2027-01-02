// The search of every list that somebody chooses from. It knows nothing of this board, so that it can move to mobilecn.

/** What a row is found by: its name, and the other words that stand for it. */
export type Words = { name: string; more?: string[] }
/** From and to of the letters that fit. */
export type Mark = [from: number, to: number]
/** `at` is how well it fits: the lower, the better. From `TYPO` on, only something like it was found. */
export type Found<T> = { one: T; at: number; marks: Mark[] }

const SIGNS = /[-_./:\s]/g
// One letter stays one letter, so that a place in the folded text is the same place in the text.
const lower = (text: string) => [...text].map((c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join("")
const fold = (text: string) => lower(text).replace(SIGNS, " ")

const EXACT = 0
const STARTS = 1
const CONTAINS = 2
// The other words in the same order, after every name.
const MORE = 3
export const TYPO = 6
const NEVER = 9

const rankIn = (text: string, q: string) => {
  const t = text.trim()
  return t === q ? EXACT : t.startsWith(q) ? STARTS : t.includes(q) ? CONTAINS : NEVER
}

// How many letters are wrong, missing, too many or swapped in the start of `text`. Stops counting above `most`.
function mistakes(word: string, text: string, most: number) {
  let before: number[] = []
  let row = Array.from({ length: text.length + 1 }, (_, i) => i)
  for (let i = 1; i <= word.length; i++) {
    const next = [i]
    for (let j = 1; j <= text.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (word[i - 1] === text[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && word[i - 1] === text[j - 2] && word[i - 2] === text[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1)
    }
    if (Math.min(...next) > most) return most + 1
    before = row
    row = next
  }
  return Math.min(...row)
}
// Short words have too many neighbours.
const allowed = (word: string) => (word.length < 4 ? 0 : word.length < 8 ? 1 : 2)
const isNear = (word: string, texts: string[]) => texts.some((t) => t.includes(word) || (allowed(word) > 0 && t.split(" ").some((part) => part[0] === word[0] && mistakes(word, part, allowed(word)) <= allowed(word))))

function marksIn(text: string, q: string, words: string[]): Mark[] {
  const whole = text.indexOf(q)
  if (whole >= 0) return [[whole, whole + q.length]]
  const found = words.flatMap((w): Mark[] => (text.includes(w) ? [[text.indexOf(w), text.indexOf(w) + w.length]] : [])).sort((a, b) => a[0] - b[0])
  const joined: Mark[] = []
  for (const mark of found) {
    const last = joined.at(-1)
    if (last && mark[0] <= last[1]) last[1] = Math.max(last[1], mark[1])
    else joined.push(mark)
  }
  return joined
}

/**
 * What fits to the text, the best first: the exact name, a name that starts with it, a name that contains it, then the other words.
 * Equal ones keep the order they came in, or the one of `tie`. With small typing mistakes it is only found when nothing else is.
 */
export function find<T>(all: readonly T[], text: string, wordsOf: (one: T) => Words, tie?: (a: T, b: T) => number): Found<T>[] {
  if (!text.trim()) return all.map((one) => ({ one, at: EXACT, marks: [] }))
  // Somebody who types only a sign looks for that sign.
  const plain = fold(text).trim() ? fold : lower
  const q = plain(text).trim().replace(/\s+/g, " ")
  // What was typed without a space, such as owner/name, belongs together.
  const words = text.trim().split(/\s+/).map((w) => plain(w).trim()).filter(Boolean)
  const rows = all.map((one) => {
    const { name, more = [] } = wordsOf(one)
    return { one, name: plain(name), more: more.map(plain) }
  })
  const rank = ({ name, more }: (typeof rows)[number]) => {
    const own = rankIn(name, q)
    if (own < NEVER) return own
    if (words.length > 1 && words.every((w) => name.includes(w))) return CONTAINS
    const other = Math.min(NEVER, ...more.map((m) => rankIn(m, q)))
    if (other < NEVER) return MORE + other
    return words.every((w) => name.includes(w) || more.some((m) => m.includes(w))) ? MORE + CONTAINS : NEVER
  }
  let found = rows.map((row) => ({ row, at: rank(row) })).filter((f) => f.at < NEVER)
  if (!found.length) found = rows.filter((r) => words.every((w) => isNear(w, [r.name, ...r.more]))).map((row) => ({ row, at: TYPO }))
  return found.sort((a, b) => a.at - b.at || (tie?.(a.row.one, b.row.one) ?? 0)).map(({ row, at }) => ({ one: row.one, at, marks: marksIn(row.name, q, words) }))
}
