import { ChevronDownIcon, CircleCheckIcon, CircleDotIcon, PencilIcon, TagIcon, Trash2Icon, UserPlusIcon } from "lucide-react"
import { type FormEvent, type KeyboardEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { addComment, ask, closeIssues, editComment, openWindow, reopenIssues, say, setDraft, setTitle, useActions, useDraft } from "@/lib/actions"
import { type Issue, keyOf, type Target } from "@/lib/issues"
import { cn } from "@/lib/utils"
import { MOD } from "@/lib/view"

// What the last change came to, with the way back if there is one.
export function NoteText({ className }: { className?: string }) {
  const { note } = useActions()
  if (!note) return null
  return (
    <span className={cn("flex items-center gap-1", className)}>
      <span className={cn("py-1.5 pr-3 max-md:py-2.5", note.bad && "text-destructive")}>{note.text}</span>
      {note.undo && (
        <Button variant="ghost" className="max-md:h-11" onClick={note.undo}>
          Undo
        </Button>
      )}
    </span>
  )
}

const small = "font-normal max-md:h-11"
// Ctrl and Enter send a text.
const onSend = (send: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return
  e.preventDefault()
  send()
}

export function IssueButtons({ issue, onTitle }: { issue: Issue; onTitle: () => void }) {
  const issues = [issue]
  return (
    <div className="-mx-3 flex flex-wrap">
      {issue.state === "OPEN" ? (
        <Button variant="ghost" className={small} onClick={() => openWindow({ what: "close", issues })}>
          <CircleCheckIcon />
          Close
        </Button>
      ) : (
        <Button variant="ghost" className={small} onClick={() => reopenIssues(issues)}>
          <CircleDotIcon />
          Reopen
        </Button>
      )}
      <Button variant="ghost" className={small} onClick={() => openWindow({ what: "labels", issues })}>
        <TagIcon />
        Labels
      </Button>
      <Button variant="ghost" className={small} onClick={() => openWindow({ what: "people", issues })}>
        <UserPlusIcon />
        Assign
      </Button>
      <Button variant="ghost" className={small} onClick={onTitle}>
        <PencilIcon />
        Edit title
      </Button>
    </div>
  )
}

// `data-edit` keeps Escape for the field: it cancels the edit and leaves the issue open.
export function TitleForm({ issue, onDone }: { issue: Issue; onDone: () => void }) {
  const [title, setText] = useState(issue.title)
  function save(e: FormEvent) {
    e.preventDefault()
    const next = title.trim()
    if (!next) return
    onDone()
    if (next !== issue.title) setTitle(issue, next)
  }
  return (
    <form data-edit="" onSubmit={save} className="space-y-2" onKeyDown={(e) => e.key === "Escape" && onDone()}>
      <Input autoFocus aria-label="Title" maxLength={256} className="max-md:h-11" value={title} onChange={(e) => setText(e.target.value)} />
      <div className="flex gap-2">
        <Button type="submit" className="max-md:h-11" disabled={!title.trim()}>
          Save
        </Button>
        <Button type="button" variant="ghost" className="max-md:h-11" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export function CommentBox({ issue }: { issue: Issue }) {
  const key = keyOf(issue)
  const text = useDraft(key)
  const [busy, setBusy] = useState(false)
  const isOpen = issue.state === "OPEN"
  const empty = !text.trim()
  async function run(go: () => Promise<boolean>) {
    if (busy || empty) return
    setBusy(true)
    await go()
    setBusy(false)
  }
  const send = () => run(() => addComment(issue, text))
  return (
    <div className="space-y-2">
      <Textarea aria-label="Comment" placeholder="Write a comment" maxLength={65_000} disabled={busy} value={text} onChange={(e) => setDraft(key, e.target.value)} onKeyDown={onSend(send)} />
      {!empty && (
        <div className="flex flex-wrap gap-2">
          <Button className="max-md:h-11" disabled={busy} data-tip="Send" data-keys={`${MOD} Enter`} onClick={send}>
            {busy ? "Sending" : "Comment"}
          </Button>
          <div className="flex">
            <Button variant="ghost" className="max-md:h-11" disabled={busy} onClick={() => run(() => (isOpen ? closeIssues([issue], "completed", { comment: text }) : reopenIssues([issue], text)))}>
              {isOpen ? "Comment and close" : "Comment and reopen"}
            </Button>
            {isOpen && (
              <Button variant="ghost" size="icon" className="max-md:size-11" disabled={busy} aria-label="Choose why it is closed" data-tip="Choose why it is closed" onClick={() => openWindow({ what: "close", issues: [issue], comment: text })}>
                <ChevronDownIcon />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// The number in the address of a comment, which GitHub asks for.
export const commentIn = (url: string) => Number(/#issuecomment-(\d+)$/.exec(url)?.[1] ?? 0)

export function OwnComment({ target, comment, onEdit }: { target: Target; comment: number; onEdit: () => void }) {
  return (
    <span className="-my-2 -mr-2 flex">
      <Button variant="ghost" size="icon-sm" className="max-md:size-11" aria-label="Edit comment" data-tip="Edit" onClick={onEdit}>
        <PencilIcon />
      </Button>
      <Button variant="ghost" size="icon-sm" className="max-md:size-11" aria-label="Delete comment" data-tip="Delete" onClick={() => openWindow({ what: "delete", target, comment })}>
        <Trash2Icon />
      </Button>
    </span>
  )
}

// The page knows a comment only as it looks, so its text is asked for before an edit.
export function useCommentEdit(target: Target | undefined) {
  const [edit, setEdit] = useState<{ comment: number; text: string | null } | null>(null)
  const start = async (comment: number) => {
    if (!target) return
    setEdit({ comment, text: null })
    try {
      const { body } = await ask({ what: "comment", repo: target.repo, number: target.number, comment })
      setEdit((now) => (now?.comment === comment ? { comment, text: body } : now))
    } catch (e) {
      setEdit(null)
      say((e as Error).message, { bad: true })
    }
  }
  return { edit, start, stop: () => setEdit(null) }
}

export function CommentForm({ target, comment, text, onDone }: { target: Target; comment: number; text: string; onDone: () => void }) {
  const [body, setBody] = useState(text)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (busy || !body.trim()) return
    setBusy(true)
    const fine = body === text || (await editComment(target, comment, body))
    setBusy(false)
    if (fine) onDone()
  }
  return (
    <div data-edit="" className="space-y-2" onKeyDown={(e) => e.key === "Escape" && onDone()}>
      <Textarea autoFocus aria-label="Comment" maxLength={65_000} disabled={busy} className="bg-background" value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={onSend(save)} />
      <div className="flex gap-2">
        <Button className="max-md:h-11" disabled={busy || !body.trim()} onClick={save}>
          {busy ? "Saving" : "Save"}
        </Button>
        <Button variant="ghost" className="max-md:h-11" disabled={busy} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
