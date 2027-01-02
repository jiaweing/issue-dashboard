type At = { repo: string; number: number }
export type Reason = "completed" | "not_planned" | "duplicate"
export type Task =
  | ({ do: "close"; reason: Reason; of?: number } & At)
  | ({ do: "reopen" } & At)
  | ({ do: "comment"; body: string } & At)
  | ({ do: "editComment"; comment: number; body: string } & At)
  | ({ do: "deleteComment"; comment: number } & At)
  | ({ do: "title"; title: string } & At)
  | ({ do: "labels" | "people"; add: string[]; remove: string[] } & At)
  | { do: "create"; repo: string; title: string; body: string; labels: string[]; people: string[] }
  | { do: "rerun"; repo: string; run: number }
  | { do: "renameLabel"; repo: string; from: string; to: string }
// `number` is the number of a new issue.
export type Result = { error?: string; number?: number }

export type Answers = {
  me: { me: string }
  repos: { name: string; isPrivate: boolean }[]
  options: { labels: { name: string; color: string }[]; people: string[] }
  runs: { id: number; name: string; title: string; state: string | null; branch: string; at: string; url: string }[]
  comment: { body: string }
}
export type Question = { what: "me" } | { what: "repos" } | { what: "options" | "runs"; repo: string } | ({ what: "comment"; comment: number } & At)

export type Job = { id: string; tasks: Task[]; results: Result[]; begun?: number }
export function check(body: unknown): { ask?: Question; job?: { id: string; tasks: Task[] } } | null
export function gitHub(send: (path: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<Response>, options?: { isApp?: boolean }): {
  write: (task: Task) => Promise<Result | undefined>
  ask: (question: Question) => Promise<unknown>
}
export function work(job: Job, write: (task: Task) => Promise<Result | undefined>, save: () => unknown, goesOn?: () => boolean): Promise<void>
