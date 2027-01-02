import { ChevronDownIcon, CircleCheckIcon, CircleDotIcon, PencilIcon, TagIcon, TextIcon, Trash2Icon, UserPlusIcon } from "lucide-react"
import { useState } from "react"
import { markOf } from "../actions.mjs"
import { Button } from "@/components/ui/button"
import { addComment, ask, closeIssues, draftOf, editComment, openWindow, reopenIssues, say, setBody, setDraft, useActions, useDraft } from "@/lib/actions"
import { plain, withEndings } from "@/lib/endings"
import { type Issue, keyOf, type Target } from "@/lib/issues"
import { keyHint } from "@/lib/keys"
import { cn } from "@/lib/utils"
import { MyAvatar, WritingBox } from "@/writing-box"
import type { Person } from "@/writing-menu"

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

export function IssueButtons({ issue, onTitle, onText }: { issue: Issue; onTitle: () => void; onText?: () => void }) {
  const issues = [issue]
  return (
    <div className="-mx-3 flex flex-wrap">
      {issue.state === "OPEN" ? (
        <Button variant="ghost" className={small} data-tip="Close" {...keyHint("state")} onClick={() => openWindow({ what: "close", issues })}>
          <CircleCheckIcon />
          Close
        </Button>
      ) : (
        <Button variant="ghost" className={small} data-tip="Reopen" {...keyHint("state")} onClick={() => reopenIssues(issues)}>
          <CircleDotIcon />
          Reopen
        </Button>
      )}
      <Button variant="ghost" className={small} data-tip="Labels" {...keyHint("labels")} onClick={() => openWindow({ what: "labels", issues })}>
        <TagIcon />
        Labels
      </Button>
      <Button variant="ghost" className={small} data-tip="Assign" {...keyHint("assign")} onClick={() => openWindow({ what: "people", issues })}>
        <UserPlusIcon />
        Assign
      </Button>
      <Button variant="ghost" className={small} data-tip="Rename" {...keyHint("rename")} onClick={onTitle}>
        <PencilIcon />
        Edit title
      </Button>
      {onText && (
        <Button variant="ghost" className={small} onClick={onText}>
          <TextIcon />
          Edit text
        </Button>
      )}
    </div>
  )
}

export function CommentBox({ issue, people }: { issue: Issue; people: Person[] }) {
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
    // In line with the pictures of the comments below.
    <div className="flex gap-2 pl-4">
      <MyAvatar className="mt-2" />
      <div className="min-w-0 flex-1 space-y-2">
        <WritingBox repo={issue.repo} label="Comment" placeholder="Write a comment" disabled={busy} value={text} onChange={(to) => setDraft(key, to)} onSend={send} people={people} />
        {!empty && (
          <div className="flex flex-wrap gap-2">
            <Button className="max-md:h-11" disabled={busy} data-tip="Send" {...keyHint("send")} onClick={send}>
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

/** The text of the issue itself, where a comment has its number. */
export const DESCRIPTION = 0

// The page knows a text only as it looks, so the text itself is asked for before an edit.
export function useTextEdit(target: Target | undefined) {
  const [edit, setEdit] = useState<{ comment: number; text: string | null } | null>(null)
  const start = async (comment: number) => {
    if (!target) return
    const { repo, number } = target
    setEdit({ comment, text: null })
    try {
      const { body } = await ask(comment === DESCRIPTION ? { what: "body", repo, number } : { what: "comment", repo, number, comment })
      setEdit((now) => (now?.comment === comment ? { comment, text: body } : now))
    } catch (e) {
      setEdit(null)
      say((e as Error).message, { bad: true })
    }
  }
  return { edit, start, stop: () => setEdit(null) }
}

export function TextForm({ target, comment, text, people, onDone }: { target: Target; comment: number; text: string; people: Person[]; onDone: () => void }) {
  // A draft belongs to the text it was made from.
  const key = `${keyOf(target)} ${comment} ${markOf(text)}`
  const before = plain(text)
  const [body, setBodyText] = useState(() => draftOf(key) || before)
  const [busy, setBusy] = useState(false)
  const isText = comment === DESCRIPTION
  const canSave = !busy && (isText || !!body.trim())
  const write = (to: string) => {
    setBodyText(to)
    setDraft(key, to === before ? "" : to)
  }
  async function save() {
    if (!canSave) return
    setBusy(true)
    const next = withEndings(text, body)
    const fine = body === before || (await (isText ? setBody(target, text, next) : editComment(target, comment, next)))
    setBusy(false)
    if (!fine) return
    setDraft(key, "")
    onDone()
  }
  return (
    <div data-edit="" className="space-y-2" onKeyDown={(e) => e.key === "Escape" && onDone()}>
      <WritingBox autoFocus repo={target.repo} label={isText ? "Description" : "Comment"} disabled={busy} className={isText ? undefined : "bg-background"} value={body} onChange={write} onSend={save} people={people} />
      <div className="flex gap-2">
        <Button className="max-md:h-11" disabled={!canSave} onClick={save}>
          {busy ? "Saving" : "Save"}
        </Button>
        <Button
          variant="ghost"
          className="max-md:h-11"
          disabled={busy}
          onClick={() => {
            setDraft(key, "")
            onDone()
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  )
}
