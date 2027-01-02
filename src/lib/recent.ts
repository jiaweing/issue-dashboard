// What somebody picked last and what they pinned. It knows nothing of this board, so that it can move to mobilecn.

/** `text` is for what cannot be named by its id alone later on. */
export type Kept = { id: string; text?: string }
export type List = { recent: Kept[]; pinned: Kept[] }
/** Where it is kept. Another place can send it to an account, as long as it answers at once. */
export type Place = Pick<Storage, "getItem" | "setItem" | "removeItem">
type Options = {
  /** Read every time, so that another account gets its own. */
  key: () => string
  place?: Place
  /** More than are shown, because a list does not always have all of them. */
  most?: number
}

const NOTHING: List = { recent: [], pinned: [] }

/** One for a whole app. Each list in it has a name, such as "repo", and lists with the same name share what they know. */
export function createMemory({ key, place = localStorage, most = 20 }: Options) {
  const listeners = new Set<() => void>()
  let last = { raw: "", lists: {} as Record<string, List> }

  function read() {
    let raw = ""
    try {
      raw = place.getItem(key()) ?? ""
      if (raw !== last.raw) last = { raw, lists: raw ? JSON.parse(raw) : {} }
    } catch {
      last = { raw, lists: {} }
    }
    return last.lists
  }
  function change(name: string, to: (list: List) => List) {
    const lists = { ...read(), [name]: to(listOf(name)) }
    try {
      place.setItem(key(), JSON.stringify(lists))
    } catch {
      // A full or closed store only means that nothing is remembered.
    }
    for (const tell of listeners) tell()
  }
  const listOf = (name: string) => read()[name] ?? NOTHING
  const without = (kept: Kept[], id: string) => kept.filter((k) => k.id !== id)

  return {
    listOf,
    /** The newest comes first. */
    add: (name: string, one: Kept) => change(name, (l) => ({ ...l, recent: [one, ...without(l.recent, one.id)].slice(0, most) })),
    remove: (name: string, id: string) => change(name, (l) => ({ ...l, recent: without(l.recent, id) })),
    clear: (name: string) => change(name, (l) => ({ ...l, recent: [] })),
    /** Pins it, or takes the pin away. The newest pin comes last, so the others stay in their place. */
    pin: (name: string, one: Kept) => change(name, (l) => ({ ...l, pinned: l.pinned.some((k) => k.id === one.id) ? without(l.pinned, one.id) : [...l.pinned, one] })),
    listen(tell: () => void) {
      listeners.add(tell)
      // Another tab.
      const onStorage = (e: StorageEvent) => e.key === key() && tell()
      addEventListener("storage", onStorage)
      return () => {
        listeners.delete(tell)
        removeEventListener("storage", onStorage)
      }
    },
  }
}
export type Memory = ReturnType<typeof createMemory>
