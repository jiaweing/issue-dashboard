import { useSyncExternalStore } from "react"

type Offer = Event & { prompt: () => Promise<{ outcome: string }> }
let offer: Offer | null = null
const listeners = new Set<() => void>()
function change(next: Offer | null) {
  offer = next
  for (const listener of listeners) listener()
}

// Runs before the page is drawn, because the browser makes its offer only once.
export function startApp() {
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault()
    change(e as Offer)
  })
  addEventListener("appinstalled", () => change(null))
  if (!import.meta.env.PROD) return
  navigator.serviceWorker?.register("/sw.js").catch(() => {})

  // An installed app can stay open for days. It takes a new version when nobody looks at it.
  const script = document.querySelector<HTMLScriptElement>("script[type=module][src*='/assets/']")
  let timer = 0
  async function renew() {
    const html = await fetch("/", { cache: "no-store" }).then((res) => (res.ok ? res.text() : ""), () => "")
    if (!document.hidden) return
    if (html.includes("/assets/") && !html.includes(new URL(script!.src).pathname)) location.reload()
    else timer = window.setTimeout(renew, 3_600_000)
  }
  if (script)
    document.addEventListener("visibilitychange", () => {
      clearTimeout(timer)
      if (document.hidden) timer = window.setTimeout(renew, 60_000)
    })
}

// A function while the browser offers to install the app.
export function useInstall() {
  const now = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => offer,
  )
  return now && (() => now.prompt().then(() => change(null), () => change(null)))
}
