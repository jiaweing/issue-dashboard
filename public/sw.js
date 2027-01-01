// Keeps the page and the author pictures, so the app opens without a connection.
// The page itself keeps the last numbers. Answers of /api are never kept here.
const SHELL = "shell-1"
const PICTURES = "pictures-1"
const filesIn = (html) => [...new Set(html.match(/\/assets\/[\w.-]+/g) ?? [])]

// The newest page replaces the kept one, together with its files.
async function keep(res) {
  const html = await res.text()
  const files = filesIn(html)
  const cache = await caches.open(SHELL)
  for (const file of files) if (!(await cache.match(file))) await cache.add(file)
  await cache.put("/", new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }))
  for (const { url } of await cache.keys()) {
    const path = new URL(url).pathname
    if (path.startsWith("/assets/") && !files.includes(path)) await cache.delete(url)
  }
}

async function page(event) {
  try {
    const res = await fetch(event.request, { signal: AbortSignal.timeout(5000) })
    if (res.ok && res.headers.get("content-type")?.includes("text/html")) event.waitUntil(keep(res.clone()).catch(() => {}))
    return res
  } catch {
    return (await caches.match("/")) ?? Response.error()
  }
}

async function picture(event) {
  const cache = await caches.open(PICTURES)
  const kept = await cache.match(event.request)
  const fresh = fetch(event.request).then((res) => {
    if (res.ok) event.waitUntil(cache.put(event.request, res.clone()))
    return res
  })
  if (!kept) return fresh
  event.waitUntil(fresh.catch(() => {}))
  return kept
}

self.addEventListener("install", (event) => {
  self.skipWaiting()
  event.waitUntil(fetch("/", { cache: "no-store" }).then(keep))
})
self.addEventListener("activate", (event) => {
  const clear = async () => {
    for (const name of await caches.keys()) if (name !== SHELL && name !== PICTURES) await caches.delete(name)
    await self.clients.claim()
  }
  event.waitUntil(clear())
})
self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== "GET") return
  if (url.hostname === "avatars.githubusercontent.com" && request.mode === "cors") return event.respondWith(picture(event))
  if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return
  if (request.mode === "navigate") return event.respondWith(page(event))
  if (url.pathname.startsWith("/assets/")) event.respondWith(caches.match(request).then((kept) => kept ?? fetch(request)))
})
