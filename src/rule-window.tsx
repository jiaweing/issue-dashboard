import { ArrowLeftIcon, PencilIcon, PlusIcon, XIcon } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { Picker } from "@/board"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerBody, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Editable } from "@/editable"
import { say } from "@/lib/actions"
import { type Issue, ownerOf, type Repo, short } from "@/lib/issues"
import { canBeNone, type Cond, factOfLabel, factsOf, type Field, FIELDS, type Group, hashOf, isGroup, isTime, MAX, newId, opOf, opsOf, type Part, peopleOf, print, privateIn, readRule, type Rule, sift, spanOf, titleOfRule, UNITS, valueText, WHOLE, withOp } from "@/lib/rules"
import { cn } from "@/lib/utils"
import { type Board, LISTS, nameOf, repoOf, usePhone } from "@/lib/view"

// Every rule of the board, and the builder for one of them.

// What the window shows: the rules as seen from a panel, one of them, or one that came with a link.
export type Opening = { place: string; rule?: Rule; isShared?: boolean }
export const draftOf = (place: string, from: { name?: string; text: string } = { text: "" }): Rule => ({ id: newId(), name: from.name || undefined, text: from.text, in: [place] })

type Props = {
  at: Opening | null
  onAt: (at: Opening | null) => void
  rules: Rule[]
  onRules: (change: (rules: Rule[]) => Rule[], note?: string) => void
  layout: Board
  repos: Repo[]
  issues: Issue[]
  // The address of this board, for a link.
  path: string
}

export function RuleWindow({ at, onAt, ...rest }: Props) {
  const phone = usePhone()
  // Keeps its content while it goes away.
  const [last, setLast] = useState<{ at: Opening; id: number } | null>(null)
  if (at && at !== last?.at) setLast({ at, id: (last?.id ?? 0) + 1 })
  if (!last) return null
  const body = <Body key={last.id} at={last.at} onClose={() => onAt(null)} {...rest} />
  const onOpenChange = (open: boolean) => !open && onAt(null)
  // Escape ends the edit of a name first.
  const onEscapeKeyDown = (e: KeyboardEvent) => document.activeElement?.closest("[data-edit]") && e.preventDefault()
  return phone ? (
    <Drawer open={!!at} onOpenChange={onOpenChange}>
      <DrawerContent aria-describedby={undefined} onEscapeKeyDown={onEscapeKeyDown}>
        {body}
      </DrawerContent>
    </Drawer>
  ) : (
    <Dialog open={!!at} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} showCloseButton={false} onEscapeKeyDown={onEscapeKeyDown} className="top-[10vh] flex max-h-[80vh] translate-y-0 flex-col gap-0 overflow-hidden bg-popover p-0 sm:max-w-xl">
        {body}
      </DialogContent>
    </Dialog>
  )
}

type BodyProps = Omit<Props, "at" | "onAt"> & { at: Opening; onClose: () => void }
function Body({ at, onClose, ...rest }: BodyProps) {
  const [draft, setDraft] = useState(at.rule ?? null)
  if (!draft) return <List {...rest} place={at.place} onEdit={setDraft} />
  return <Editor key={draft.id} {...rest} rule={draft} isShared={!!at.isShared} onBack={at.rule ? undefined : () => setDraft(null)} onDone={at.rule ? onClose : () => setDraft(null)} />
}

function Frame({ title, action, onBack, children }: { title: string; action?: ReactNode; onBack?: () => void; children: ReactNode }) {
  const Title = usePhone() ? DrawerTitle : DialogTitle
  return (
    <>
      <div className="flex min-h-11 shrink-0 items-center gap-1 px-4 md:pt-2">
        {onBack && (
          <Button variant="ghost" size="icon" className="-ml-2 max-md:size-11" aria-label="Back" onClick={onBack}>
            <ArrowLeftIcon />
          </Button>
        )}
        <Title className="min-w-0 flex-1 truncate text-base leading-normal">{title}</Title>
        {action}
      </div>
      <DrawerBody className="space-y-4 px-4 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</DrawerBody>
    </>
  )
}

const placeName = (layout: Board, place: string) => (place === WHOLE ? "Whole board" : nameOf(layout, place))

type ListProps = Omit<BodyProps, "at" | "onClose"> & { place: string; onEdit: (rule: Rule) => void }
function List({ rules, onRules, layout, place, onEdit }: ListProps) {
  const change = (rule: Rule, next: Partial<Rule>, note?: string) => onRules((all) => all.map((r) => (r.id === rule.id ? { ...r, ...next } : r)), note)
  const isHere = (rule: Rule) => rule.in.includes(WHOLE) || rule.in.includes(place)
  return (
    <Frame
      title={place === WHOLE ? "Rules" : `Rules for ${placeName(layout, place)}`}
      action={
        <Button variant="ghost" className="max-md:h-11" disabled={rules.length >= MAX.rules} onClick={() => onEdit(draftOf(place))}>
          <PlusIcon />
          New rule
        </Button>
      }
    >
      {!rules.length && <p className="py-4 text-sm text-pretty text-muted-foreground">A rule says which cards you see. Right click a card for a quick one, or make one here.</p>}
      <ul className="space-y-1">
        {[...rules]
          .sort((a, b) => Number(isHere(b)) - Number(isHere(a)))
          .map((rule) => {
            const title = titleOfRule(rule)
            return (
              <li key={rule.id} data-rule={rule.id} className="flex min-h-11 items-center gap-2">
                <span className={cn("min-w-0 flex-1", (rule.off || !rule.in.length) && "text-muted-foreground")}>
                  <Editable className="block truncate py-0.5 text-sm" value={title} label="Name of the rule" maxLength={MAX.name} onSave={(name) => change(rule, { name }, "Rule renamed")} />
                  <span className="block truncate text-xs text-muted-foreground">{rule.in.length ? rule.in.map((p) => placeName(layout, p)).join(", ") : "Not used"}</span>
                </span>
                {!isHere(rule) && (
                  <Button variant="ghost" className="shrink-0 max-md:h-11" onClick={() => change(rule, { in: [...rule.in, place], off: undefined })}>
                    Use here
                  </Button>
                )}
                <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground max-md:size-11" aria-label={`Edit ${title}`} data-tip="Edit" onClick={() => onEdit(rule)}>
                  <PencilIcon />
                </Button>
                <label className="flex shrink-0 items-center justify-center max-md:size-11">
                  <Switch aria-label={title} checked={!rule.off} onCheckedChange={(on) => change(rule, { off: on ? undefined : true })} />
                </label>
              </li>
            )
          })}
      </ul>
    </Frame>
  )
}

// Changes one part deep inside a group. Null takes it out.
function editAt(group: Group, [at, ...rest]: number[], change: (part: Part) => Part | null): Group {
  return {
    ...group,
    of: group.of.flatMap((part, i) => {
      if (i !== at) return [part]
      const next = rest.length && isGroup(part) ? editAt(part, rest, change) : change(part)
      return next ? [next] : []
    }),
  }
}
const partAt = (group: Group, path: number[]) => path.reduce<Part | undefined>((part, at) => (part && isGroup(part) ? part.of[at] : undefined), group)
function emptyCond(field: Field): Cond {
  const op = Object.keys(opsOf(field))[0] as Cond["op"]
  return { field, op, not: false, values: isTime(field) ? ["7d"] : field === "state" ? ["open"] : [] }
}

type EditorProps = Omit<BodyProps, "at" | "onClose"> & { rule: Rule; isShared: boolean; onBack?: () => void; onDone: () => void }
function Editor({ rule, rules, onRules, layout, repos, issues, path, isShared, onBack, onDone }: EditorProps) {
  const isNew = !rules.some((r) => r.id === rule.id)
  const [name, setName] = useState(rule.name ?? "")
  const [places, setPlaces] = useState(rule.in)
  const [text, setText] = useState(rule.text)
  const [group, setGroup] = useState<Group>(() => (rule.text ? readRule(rule.text).group : { join: "all", of: [emptyCond("repo")] }))
  const [asText, setAsText] = useState(!!readRule(rule.text).error)
  const [choosing, setChoosing] = useState<number[] | null>(null)
  const [warned, setWarned] = useState<string[] | null>(null)

  const now = asText ? text.trim() : print(group)
  const error = now ? readRule(now).error || (now.length > MAX.text ? "This rule is too long." : "") : ""
  const shown = useMemo(() => (now && !error ? sift(issues, [{ id: "draft", text: now, in: [WHOLE] }], Date.now(), factsOf).shown.length : issues.length), [issues, now, error])
  const isFull = isNew && rules.length >= MAX.rules

  function show(next: string) {
    if (next === "text") setText(now)
    // Text with a mistake in it can't be shown as parts.
    else if (next === "parts" && !error) setGroup(readRule(now).group)
    else return
    setAsText(next === "text")
  }
  function save() {
    const next: Rule = { id: rule.id, name: name.trim() || undefined, text: now, in: places, off: rule.off }
    onRules((all) => (all.some((r) => r.id === rule.id) ? all.map((r) => (r.id === rule.id ? next : r)) : [...all, next]), isNew ? "Rule saved" : undefined)
    onDone()
  }
  function share(isSure: boolean) {
    const secret = privateIn({ name, text: now }, repos)
    if (secret.length && !isSure) return setWarned(secret)
    setWarned(null)
    navigator.clipboard.writeText(`${location.origin}${path}${hashOf({ name: name.trim(), text: now })}`).then(
      () => say("Link copied"),
      () => say("This browser does not allow copying", { bad: true }),
    )
  }

  const chosen = choosing && partAt(group, choosing)
  if (choosing && chosen && !isGroup(chosen)) return <Values cond={chosen} repos={repos} issues={issues} onBack={() => setChoosing(null)} onChange={(values) => setGroup((g) => editAt(g, choosing, (part) => ({ ...(part as Cond), values })))} />

  // Every panel that is on the board, and those that the rule is used in already.
  const panels = [...new Set([...Object.keys(LISTS), ...layout.panels.filter(repoOf), ...places.filter((p) => p !== WHOLE)])]
  return (
    <Frame
      title={isShared ? "A shared rule" : isNew ? "New rule" : "Edit rule"}
      onBack={onBack}
      action={
        <Button size="sm" className="max-md:h-11" disabled={!now || !!error || isFull} onClick={save}>
          Save
        </Button>
      }
    >
      {isShared && <p className="text-sm text-pretty text-muted-foreground">Somebody sent you this rule. It does nothing before you save it.</p>}
      {isFull && <p className="text-sm text-destructive">There is room for {MAX.rules} rules. Delete one first.</p>}
      <Input aria-label="Name" placeholder="Name, if you want" className="max-md:h-11" maxLength={MAX.name} value={name} onChange={(e) => setName(e.target.value)} />
      <ToggleGroup type="single" aria-label="Edit as" value={asText ? "text" : "parts"} onValueChange={show}>
        <ToggleGroupItem value="parts" className="max-md:h-11" disabled={asText && !!error}>
          Builder
        </ToggleGroupItem>
        <ToggleGroupItem value="text" className="max-md:h-11">
          Text
        </ToggleGroupItem>
      </ToggleGroup>
      {asText ? (
        <div className="space-y-2">
          <Textarea aria-label="Rule as text" aria-invalid={!!error} className="font-mono" placeholder="-repo:owner/name label:bug updated:>7d" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : (
            <p className="text-xs text-pretty text-muted-foreground">A minus leaves out, a comma means either, OR and brackets make groups. Words: {Object.keys(FIELDS).join(", ")}.</p>
          )}
        </div>
      ) : (
        <GroupParts group={group} path={[]} onEdit={(path, change) => setGroup((g) => (path.length ? editAt(g, path, change) : ((change(g) as Group | null) ?? g)))} onChoose={setChoosing} />
      )}
      <p className="text-sm text-muted-foreground tabular-nums" role="status">
        {now && !error ? `Shows ${shown} of ${issues.length} issues` : "Nothing is filled in yet"}
      </p>
      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium text-muted-foreground">Used in</legend>
        <div className="flex flex-wrap gap-1.5 max-md:gap-2">
          {[WHOLE, ...panels].map((place) => {
            const on = places.includes(place)
            return (
              <Button key={place} variant="ghost" aria-pressed={on} disabled={place !== WHOLE && places.includes(WHOLE)} className={cn("h-8 max-w-full min-w-0 font-normal max-md:h-11", on && "bg-foreground/10")} onClick={() => setPlaces(place === WHOLE ? (on ? [] : [WHOLE]) : on ? places.filter((p) => p !== place) : [...places, place])}>
                <span className="truncate">{placeName(layout, place)}</span>
              </Button>
            )
          })}
        </div>
      </fieldset>
      {warned && (
        <div role="alert" className="space-y-2 rounded-md bg-destructive/10 p-3 text-sm">
          <p className="text-pretty">The link gives away the name of {warned.length === 1 ? "a repo that is private" : "repos that are private"} or not known here: {warned.join(", ")}</p>
          <Button variant="ghost" className="max-md:h-11" onClick={() => share(true)}>
            Copy anyway
          </Button>
        </div>
      )}
      <div className="-mx-2 flex items-center gap-1">
        <Button variant="ghost" className="font-normal max-md:h-11" disabled={!now || !!error} onClick={() => share(false)}>
          Copy link
        </Button>
        {!isNew && (
          <Button
            variant="ghost"
            className="ml-auto font-normal text-destructive hover:text-destructive max-md:h-11"
            onClick={() => {
              onRules((all) => all.filter((r) => r.id !== rule.id), "Rule deleted")
              onDone()
            }}
          >
            Delete
          </Button>
        )}
      </div>
    </Frame>
  )
}

// One choice out of a few. Phones have their own list for that.
function Choose({ label, options, value, onPick, className }: { label: string; options: Record<string, string>; value: string; onPick: (value: string) => void; className?: string }) {
  if (usePhone())
    return (
      <select aria-label={label} className={cn("h-11 min-w-0 rounded-md bg-secondary px-2 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50", className)} value={value} onChange={(e) => onPick(e.target.value)}>
        {Object.entries(options).map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    )
  return (
    <Select value={value} onValueChange={onPick}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(options).map(([id, text]) => (
          <SelectItem key={id} value={id}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const JOINS = { all: "All of these", any: "Any of these", none: "None of these" }
type PartsProps = { path: number[]; onEdit: (path: number[], change: (part: Part) => Part | null) => void; onChoose: (path: number[]) => void }
function GroupParts({ group, path, onEdit, onChoose }: PartsProps & { group: Group }) {
  const add = (part: Part) => onEdit(path, (g) => ({ ...(g as Group), of: [...(g as Group).of, part] }))
  return (
    <div role="group" aria-label={JOINS[group.join]} className={cn("space-y-2", path.length > 0 && "rounded-lg bg-foreground/5 p-2")}>
      <div className="flex items-center gap-1">
        <Choose label="Which of them" options={JOINS} value={group.join} onPick={(join) => onEdit(path, (g) => ({ ...(g as Group), join: join as Group["join"] }))} />
        {path.length > 0 && <Remove text="Remove this group" onClick={() => onEdit(path, () => null)} />}
      </div>
      {group.of.map((part, i) => {
        const at = [...path, i]
        // The parts have no names of their own, and only their place tells them apart.
        return isGroup(part) ? <GroupParts key={i} group={part} path={at} onEdit={onEdit} onChoose={onChoose} /> : <CondRow key={i} cond={part} onChange={(next) => onEdit(at, () => next)} onChoose={() => onChoose(at)} />
      })}
      <div className="flex flex-wrap gap-1">
        <Button variant="ghost" className="font-normal text-muted-foreground max-md:h-11" onClick={() => add(emptyCond("label"))}>
          <PlusIcon />
          Condition
        </Button>
        {path.length < 3 && (
          <Button variant="ghost" className="font-normal text-muted-foreground max-md:h-11" onClick={() => add({ join: "any", of: [emptyCond("label")] })}>
            <PlusIcon />
            Group
          </Button>
        )}
      </div>
    </div>
  )
}
const Remove = ({ text, onClick }: { text: string; onClick: () => void }) => (
  <Button variant="ghost" size="icon" className="ml-auto shrink-0 text-muted-foreground max-md:size-11" aria-label={text} onClick={onClick}>
    <XIcon />
  </Button>
)

function CondRow({ cond, onChange, onChoose }: { cond: Cond; onChange: (next: Cond | null) => void; onChoose: () => void }) {
  const { field, op, values } = cond
  const span = spanOf(values[0] ?? "") ?? { n: 7, unit: "d" as const }
  const time = (n: number, unit: string) => onChange({ ...cond, values: [`${Math.min(9999, Math.max(0, Math.floor(n) || 0))}${unit}`] })
  return (
    <div data-cond className="flex flex-wrap items-center gap-1.5">
      <Choose label="What" options={FIELDS} value={field} onPick={(to) => onChange(emptyCond(to as Field))} className="max-md:flex-1" />
      <Choose
        label="How"
        options={opsOf(field)}
        value={opOf(cond)}
        onPick={(to) => {
          const next = withOp(cond, to)
          onChange(next.op === op ? next : { ...next, values: values.filter(Boolean).slice(0, next.op === "has" ? 1 : undefined) })
        }}
        className="max-md:flex-1"
      />
      <span className="flex min-w-40 flex-1 items-center gap-1.5">
        {isTime(field) ? (
          <>
            <Input type="number" inputMode="numeric" min={0} max={9999} aria-label="How many" className="w-20 max-md:h-11" value={span.n} onChange={(e) => time(e.target.valueAsNumber, span.unit)} />
            <Choose label="Unit" options={UNITS} value={span.unit} onPick={(unit) => time(span.n, unit)} />
          </>
        ) : field === "state" ? (
          <Choose label="State" options={{ open: "open", closed: "closed" }} value={values[0]} onPick={(state) => onChange({ ...cond, values: [state] })} />
        ) : op === "has" ? (
          (values.length ? values : [""]).map((value, i) => <Input key={i} aria-label="Text" placeholder="Text" className="max-md:h-11" maxLength={200} value={value} onChange={(e) => onChange({ ...cond, values: (values.length ? values : [""]).map((v, n) => (n === i ? e.target.value : v)).filter((v) => v.trim()) })} />)
        ) : (
          <Button variant="secondary" className={cn("min-w-0 flex-1 justify-start px-3 font-normal max-md:h-11", !values.length && "text-muted-foreground")} aria-label={`Choose: ${FIELDS[field]}`} onClick={onChoose}>
            <span className="truncate">{values.length ? values.map((v) => valueText(field, v)).join(", ") : "Choose"}</span>
          </Button>
        )}
      </span>
      <Remove text="Remove this condition" onClick={() => onChange(null)} />
    </div>
  )
}

const same = (name: string) => name
const nothing = () => ""
// What a condition asks for: everything of its kind that is on the board.
function Values({ cond: { field, values }, repos, issues, onChange, onBack }: { cond: Cond; repos: Repo[]; issues: Issue[]; onChange: (values: string[]) => void; onBack: () => void }) {
  const known = useMemo(() => {
    const labels = () => issues.flatMap((i) => (i.labels ?? []).map((l) => l.name))
    const all =
      field === "repo"
        ? repos.map((r) => r.name)
        : field === "owner"
          ? repos.map((r) => ownerOf(r.name))
          : field === "label"
            ? labels()
            : field === "assignee"
              ? issues.flatMap((i) => i.people ?? [])
              : field === "author"
                ? issues.flatMap((i) => (i.by ? [i.by] : []))
                : field === "person"
                  ? issues.flatMap(peopleOf)
                  : labels().flatMap((l) => (factOfLabel(l).field === field ? factOfLabel(l).values : []))
    return [...new Set(all)].sort((a, b) => (field === "repo" ? short(a).localeCompare(short(b)) : a.localeCompare(b)))
  }, [field, repos, issues])
  const picked = values.filter(Boolean)
  const isNone = values.includes("")
  const isRepo = field === "repo"
  const isFace = isRepo || ["owner", "assignee", "author", "person"].includes(field)
  return (
    <Frame title={FIELDS[field]} onBack={onBack}>
      {canBeNone(field) && (
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm md:min-h-9">
          None
          <Switch checked={isNone} onCheckedChange={(on) => onChange(on ? ["", ...picked] : picked)} />
        </label>
      )}
      <Picker
        what={field === "person" || field === "author" || field === "assignee" ? "name" : field === "priority" ? "value" : FIELDS[field].toLowerCase()}
        pictures={isFace}
        names={[...new Set([...known, ...picked])]}
        picked={picked}
        onChange={(next) => onChange([...(isNone ? [""] : []), ...next])}
        all={false}
        textOf={isRepo ? short : same}
        noteOf={isRepo ? (name) => (name.includes("/") ? ownerOf(name) : "") : nothing}
        className="-mx-3 w-[calc(100%+1.5rem)]"
      />
    </Frame>
  )
}
