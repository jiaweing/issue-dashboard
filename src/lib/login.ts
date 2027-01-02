import { useSyncExternalStore } from "react"
import { forgetRules } from "@/lib/rule-store"
import { forgetRepos } from "@/lib/view"

// Who is logged in with GitHub. The login itself is a cookie that this page cannot read, and the server asks GitHub with it.
// What is kept here only says what to draw before the server answers.

// `tag` is another one for each login, so that nothing goes on with the next one.
export type Me = { tag: string; login: string; picture: string; accounts: string[] }
// `can` is false where the site has no login, such as a copy made of files only. `manage` is where repos are chosen for the app.
type Login = { can: boolean; me: Me | null; manage: string }

const KEPT = "issues-me"
// The board that the front page opens.
export const START = "issues-board"
// What somebody picked and searched last, for each account.
export const MEMORY = "issues-memory"
export const LAST_REPO = "issues-new-repo"
// Where somebody was when a change asked for a login.
const BACK = "issues-back"
const NOBODY: Login = { can: false, me: null, manage: "" }

function kept(): Login {
  try {
    return { ...NOBODY, ...JSON.parse(localStorage.getItem(KEPT) ?? "{}") }
  } catch {
    return NOBODY
  }
}
let login = kept()
const listeners = new Set<() => void>()
function put(next: Login) {
  if (JSON.stringify(next) === JSON.stringify(login)) return
  // The lists of the last account may hold private issues.
  if (login.me && login.me.tag !== next.me?.tag) clean(next.me?.tag)
  login = next
  if (next.can) localStorage.setItem(KEPT, JSON.stringify(next))
  else localStorage.removeItem(KEPT)
  for (const tell of listeners) tell()
}
const listen = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}
export const useLogin = () => useSyncExternalStore(listen, () => login)
export const isLoggedIn = () => !!login.me
export const loginNow = () => login.me?.login ?? ""
export const tagNow = () => login.me?.tag ?? ""
export const canLogin = () => login.can

// Another tab logged in or out.
addEventListener("storage", (e) => e.key === KEPT && put(kept()))

function clean(tag?: string) {
  forgetRepos()
  forgetRules()
  for (const key of Object.keys(localStorage)) if (key.startsWith("issues-last") || key.startsWith(`${MEMORY}:`) || key === LAST_REPO) localStorage.removeItem(key)
  for (const key of Object.keys(sessionStorage)) if (key.startsWith("issues-draft:")) sessionStorage.removeItem(key)
  // The server forgets its jobs together with the login. Sent again, they would run twice.
  try {
    localStorage.setItem("issues-jobs", JSON.stringify(JSON.parse(localStorage.getItem("issues-jobs") ?? "[]").filter((j: { mine?: string }) => !j.mine || j.mine === tag)))
  } catch {
    localStorage.removeItem("issues-jobs")
  }
}

async function readLogin() {
  const res = await fetch("/api/me", { signal: AbortSignal.timeout(15_000) })
  // Without an answer, what was known stays.
  if (res.status >= 500) throw new Error(String(res.status))
  const isAnswer = res.ok && res.headers.get("content-type")?.includes("json")
  put(isAnswer ? { ...NOBODY, ...(await res.json()) } : NOBODY)
}

// The server turned the login down, or knows another one by now. Only its own word ends a login here.
let checking: Promise<void> | null = null
export const recheck = () => (checking ??= readLogin().catch(() => {}).finally(() => (checking = null)))

const TROUBLE: Record<string, string> = {
  late: "The login took too long. Log in again.",
  stopped: "The login was cancelled.",
  refused: "GitHub refused the login. Log in again.",
  away: "GitHub is not answering. Log in again in a moment.",
}
export const keepPlace = () => sessionStorage.setItem(BACK, location.pathname)
// Runs before the page is drawn. Somebody who comes back from GitHub goes on where they were asked to log in, or gets
// their own board. Answers what went wrong.
export async function arrive(): Promise<string | undefined> {
  const back = sessionStorage.getItem(BACK)
  sessionStorage.removeItem(BACK)
  const [, trouble, isIn] = /^#(?:login=(\w+)|(in))$/.exec(location.hash) ?? []
  if (trouble || isIn) history.replaceState(history.state, "", back ?? location.pathname)
  const reading = readLogin()
  if (!isIn) {
    reading.catch(() => {})
    return trouble && (TROUBLE[trouble] ?? TROUBLE.refused)
  }
  await reading.catch(() => {})
  if (!login.me) return TROUBLE.away
  if (!back) localStorage.setItem(START, boardOf(login.me))
}

// The board of somebody: all of their accounts. The site's own one shows everybody the same public repos.
export const boardOf = (me: Me) => me.accounts.join("+")

export async function logOut() {
  const res = await fetch("/api/logout", { method: "POST", signal: AbortSignal.timeout(20_000) }).catch(() => null)
  if (!res?.ok) return false
  put({ ...login, me: null })
  clean()
  localStorage.removeItem(START)
  location.replace("/")
  return true
}
