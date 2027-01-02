import { AtSignIcon, BoldIcon, ChevronRightIcon, CircleCheckIcon, CircleDotIcon, CodeIcon, CodeXmlIcon, GitMergeIcon, GitPullRequestIcon, HashIcon, HeadingIcon, ItalicIcon, LinkIcon, ListIcon, ListOrderedIcon, ListTodoIcon, type LucideIcon, PaperclipIcon, QuoteIcon, SmileIcon, StrikethroughIcon, TableIcon } from "lucide-react"
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerBody, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { findRefs, readLatest, readOptions, type Ref } from "@/lib/actions"
import { type KeyId, textOfKey } from "@/lib/keys"
import type { Kind, Tool } from "@/lib/markdown-tools"
import { cn } from "@/lib/utils"
import { Avatar } from "@/tip"

// What can be put into a text, in a menu at the caret on a computer and in a drawer on a phone.

export type Person = { login: string; avatar?: string }
export type Place = { repo: string; people: Person[] }

export const TOOLS: { id: Tool; text: string; icon: LucideIcon; words: string; key?: KeyId }[] = [
  { id: "heading", text: "Heading", icon: HeadingIcon, words: "title h1 h2 h3" },
  { id: "bold", text: "Bold", icon: BoldIcon, words: "strong", key: "bold" },
  { id: "italic", text: "Italic", icon: ItalicIcon, words: "emphasis", key: "italic" },
  { id: "strike", text: "Strikethrough", icon: StrikethroughIcon, words: "delete" },
  { id: "quote", text: "Quote", icon: QuoteIcon, words: "blockquote" },
  { id: "code", text: "Code", icon: CodeIcon, words: "inline", key: "code" },
  { id: "codeBlock", text: "Code block", icon: CodeXmlIcon, words: "language fence pre" },
  { id: "link", text: "Link", icon: LinkIcon, words: "url address", key: "link" },
  { id: "bullets", text: "Bulleted list", icon: ListIcon, words: "unordered points" },
  { id: "numbers", text: "Numbered list", icon: ListOrderedIcon, words: "ordered" },
  { id: "tasks", text: "Task list", icon: ListTodoIcon, words: "todo checkbox" },
  { id: "table", text: "Table", icon: TableIcon, words: "columns rows" },
  { id: "details", text: "Collapsible part", icon: ChevronRightIcon, words: "details summary section fold" },
]
export const SIGNS = [
  { kind: "people", sign: "@", text: "Mention a person", icon: AtSignIcon, key: "mention" },
  { kind: "refs", sign: "#", text: "Link an issue or pull request", icon: HashIcon, key: "refer" },
  { kind: "emoji", sign: ":", text: "Emoji", icon: SmileIcon, key: "emoji" },
] as const
export const NO_FILES = "GitHub takes no files from apps. A link to a picture works."

const LANGUAGES: [string, string][] = [
  ["bash", "Shell"], ["diff", "Changes"], ["js", "JavaScript"], ["ts", "TypeScript"], ["tsx", "React"], ["json", "JSON"], ["yaml", "YAML"], ["html", "HTML"], ["css", "CSS"], ["python", "Python"], ["go", "Go"], ["rust", "Rust"],
  ["java", "Java"], ["kotlin", "Kotlin"], ["swift", "Swift"], ["c", "C"], ["cpp", "C++"], ["csharp", "C#"], ["php", "PHP"], ["ruby", "Ruby"], ["sql", "SQL"], ["graphql", "GraphQL"], ["powershell", "PowerShell"], ["dockerfile", "Docker"],
  ["toml", "TOML"], ["xml", "XML"], ["markdown", "Markdown"], ["lua", "Lua"], ["dart", "Dart"], ["elixir", "Elixir"], ["scala", "Scala"], ["mermaid", "Diagram"], ["suggestion", "Suggested change"], ["text", "Plain text"],
]
const COMMON_EMOJI = ["+1", "-1", "smile", "tada", "confused", "heart", "rocket", "eyes", "white_check_mark", "x", "warning", "bug", "fire", "pray", "thinking", "bulb"]

/** `id` is what goes into the text. */
export type Row = { id: string; text: string; note?: string; picture: ReactNode; keys?: string }

// The answer to the latest question. What is on screen stays until the next one is there.
function useAnswer<T>(key: string | null, read: () => Promise<T>, wait = 0) {
  const [answer, setAnswer] = useState<{ key: string; data?: T; failed?: string } | null>(null)
  useEffect(() => {
    if (key === null) return
    let stopped = false
    const timer = setTimeout(() => {
      read().then(
        (data) => !stopped && setAnswer({ key, data }),
        (e) => !stopped && setAnswer({ key, failed: (e as Error).message }),
      )
    }, wait)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [key])
  return { data: key === null ? undefined : answer?.data, failed: answer && answer.key === key ? answer.failed : undefined, loading: key !== null && answer?.key !== key }
}

// Those that begin with the words come first.
function best<T>(all: T[], words: string, textsOf: (one: T) => string[]) {
  if (!words) return all
  const rank = (one: T) => {
    const texts = textsOf(one).map((t) => t.toLowerCase())
    return texts.some((t) => t === words) ? 0 : texts.some((t) => t.startsWith(words)) ? 1 : texts.some((t) => t.includes(words)) ? 2 : 3
  }
  return all.map((one) => ({ one, at: rank(one) })).filter((r) => r.at < 3).sort((a, b) => a.at - b.at).map((r) => r.one)
}

const LOOK = { OPEN: "text-open", CLOSED: "text-closed", MERGED: "text-closed" }
const refIcon = ({ isPull, state }: Ref) => {
  const Icon = isPull ? (state === "MERGED" ? GitMergeIcon : GitPullRequestIcon) : state === "OPEN" ? CircleDotIcon : CircleCheckIcon
  return <Icon className={cn("size-4", LOOK[state])} />
}

/** What fits to the words. `kind` is null while nothing is asked for. */
export function useRows(kind: Kind | null, query: string, { repo, people }: Place, most = 50) {
  const words = query.trim().toLowerCase()
  const options = useAnswer(kind === "people" ? repo : null, () => readOptions(repo))
  const latest = useAnswer(kind === "refs" ? repo : null, () => readLatest(repo))
  const emoji = useAnswer(kind === "emoji" ? "all" : null, () => import("gemoji").then((m) => m.gemoji))
  const near = best(latest.data ?? [], words, (r) => [String(r.number), r.title])
  const older = useAnswer(kind === "refs" && words.length > 1 && latest.data && near.length < 5 ? `${repo} ${words}` : null, () => findRefs(repo, words), 300)

  let rows: Row[] = []
  let from: { loading: boolean; failed?: string } = { loading: false }
  if (kind === "tools") rows = best(TOOLS, words, (t) => [t.text, ...t.text.split(" "), ...t.words.split(" ")]).map((t) => ({ id: t.id, text: t.text, picture: <t.icon className="size-4" />, keys: t.key && textOfKey(t.key) }))
  if (kind === "language") rows = best(LANGUAGES, words, (l) => l).map(([id, text]) => ({ id, text, note: id, picture: null }))
  if (kind === "people") {
    from = options
    const known = new Map(people.map((p) => [p.login, p.avatar]))
    const all = [...new Set([...known.keys(), ...(options.data?.people ?? [])])].filter(Boolean)
    rows = best(all, words, (p) => [p]).slice(0, most).map((login) => ({ id: login, text: login, picture: <Avatar login={login} path={known.get(login)} size={20} /> }))
  }
  if (kind === "refs") {
    from = { loading: latest.loading || older.loading, failed: latest.failed ?? older.failed }
    const found = new Map([...near, ...(older.loading ? [] : (older.data ?? []))].map((r) => [r.number, r]))
    rows = [...found.values()].slice(0, most).map((r) => ({ id: String(r.number), text: r.title, note: `#${r.number}`, picture: refIcon(r) }))
  }
  if (kind === "emoji") {
    from = emoji
    const all = emoji.data ?? []
    const first = words ? [] : COMMON_EMOJI.flatMap((name) => all.find((e) => e.names.includes(name)) ?? [])
    rows = [...new Set([...first, ...best(all, words, (e) => [...e.names, ...e.tags, e.description])])].slice(0, most).map((e) => ({ id: e.emoji, text: e.names[0].replaceAll("_", " "), picture: <span className="w-5 text-center text-base leading-none">{e.emoji}</span> }))
  }
  return { rows, loading: from.loading, failed: from.failed }
}

export const RowText = ({ row }: { row: Row }) => (
  <>
    {row.picture}
    <span className="min-w-0 flex-1 truncate text-left">{row.text}</span>
    {(row.note || row.keys) && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{row.note ?? row.keys}</span>}
  </>
)

type Asked = { kind: Kind; query: string; place: Place; onPick: (id: string) => void; onFile?: () => void }
let asked: Asked | null = null
const listeners = new Set<() => void>()
function put(next: Asked | null) {
  asked = next
  for (const tell of listeners) tell()
}
const listen = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}
/** Opens the drawer of a phone. */
export const openInsert = (next: Asked) => put(next)

const TITLES: Record<Kind, string> = { tools: "Insert", people: "Mention a person", refs: "Link an issue or pull request", emoji: "Emoji", language: "Language of the code" }

// One for the whole page. It stands beside the other drawers, as a drawer inside of one would get its touches too.
export function InsertDrawer() {
  const now = useSyncExternalStore(listen, () => asked)
  // Keeps its content while it goes away.
  const [last, setLast] = useState<{ asked: Asked; id: number } | null>(null)
  const [picked, setPicked] = useState(false)
  if (now && now !== last?.asked) {
    setLast({ asked: now, id: (last?.id ?? 0) + 1 })
    setPicked(false)
  }
  if (!last) return null
  const { kind } = last.asked
  const shut = () => put(null)
  const pick = (run: () => void) => {
    flushSync(() => {
      setPicked(true)
      shut()
    })
    run()
  }
  return (
    <Drawer key={kind} open={!!now} onOpenChange={(open) => !open && shut()} expand={kind !== "tools"}>
      <DrawerContent aria-describedby={undefined} onCloseAutoFocus={(e) => picked && e.preventDefault()}>
        <DrawerTitle className="truncate px-5 pb-2 text-sm text-muted-foreground">{TITLES[kind]}</DrawerTitle>
        <InsertList key={last.id} {...last.asked} pick={pick} />
      </DrawerContent>
    </Drawer>
  )
}

const line = "h-11 w-full justify-start gap-3 px-3 font-normal [&_svg]:text-muted-foreground"
function InsertList({ kind, query, place, onPick, onFile, pick }: Asked & { pick: (run: () => void) => void }) {
  const [q, setQ] = useState(query)
  const { rows, loading, failed } = useRows(kind, q, place, 100)
  return (
    <>
      {kind !== "tools" && (
        <div className="shrink-0 px-4 pb-2">
          <Input aria-label="Search" placeholder="Search" autoComplete="off" autoCapitalize="none" className="h-11" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}
      <DrawerBody className="px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {rows.map((row) => (
          <Button key={row.id} variant="ghost" className={line} onClick={() => pick(() => onPick(row.id))}>
            <RowText row={{ ...row, keys: undefined }} />
          </Button>
        ))}
        {onFile && (
          <Button variant="ghost" className={cn(line, "h-auto min-h-11 whitespace-normal")} onClick={() => pick(onFile)}>
            <PaperclipIcon />
            <span className="min-w-0 flex-1 text-left">
              Picture or file
              <span className="block text-xs text-pretty text-muted-foreground">{NO_FILES}</span>
            </span>
          </Button>
        )}
        {!rows.length && <p className="py-6 text-center text-sm text-muted-foreground">{loading ? "Loading" : (failed ?? "Nothing found.")}</p>}
      </DrawerBody>
    </>
  )
}
