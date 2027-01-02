// Every address of the server, and who may call it. Nothing else answers.
//
//   all    Everybody. These show public things only and change nothing on GitHub.
//   login  Somebody who is logged in with GitHub. Their own login does the work, and GitHub decides what it may do.
//   pc     The computer that sends the public numbers, with its key.
//
// Whatever writes on GitHub or shows something private is "login". index.js checks it before the address does anything.
export const ROUTES = {
  "GET /api/state": "all",
  "GET /api/issue": "all",
  "GET /api/history": "all",
  "GET /api/login": "all",
  "GET /api/login/done": "all",
  "GET /api/me": "all",
  "POST /api/logout": "all",
  "GET /api/rules": "login",
  "PUT /api/rules": "login",
  "POST /api/my/do": "login",
  "GET /api/github/*": "login",
  "POST /api/github/graphql": "login",
  "POST /api/push": "pc",
  "PUT /api/history": "pc",
  "GET /api/live": "pc",
}

// The name of the address that a request is for, if there is one. A star stands for the rest of it.
export function routeOf(method, path) {
  const name = `${method} ${path}`
  return Object.hasOwn(ROUTES, name) && !name.endsWith("*") ? name : Object.keys(ROUTES).find((r) => r.endsWith("/*") && name.startsWith(r.slice(0, -1)))
}
