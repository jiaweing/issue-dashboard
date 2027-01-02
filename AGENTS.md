# For everybody who works on this code

## The rule that comes first

The site is public. **Nobody ever acts through somebody else's GitHub account, or sees what is private there.** This also goes for the owner of the site: they log in like everybody else.

- **Changes.** Everything that changes something on GitHub runs with the login of the person who does it, and GitHub decides what it may do. Without a login people read public repos, and every button that changes something asks them to log in.
- **Private things.** Private repos, their names, counts, issues, search results and history show only to somebody whose own login can see them.
- **No shared login.** The computer that feeds the site reads with a token without any scope. It sends public repos only and never changes anything for the site. Its own GitHub login is used on `localhost` alone.
- **Nothing is shared.** What the server keeps for somebody (login, rules, jobs) is kept under their GitHub user id. Answers that depend on the login are never cached for others. Page titles, links to share and the HTML hold nothing private.

## How it is kept

- Every address of the server is in [`worker/routes.js`](worker/routes.js) with who may call it: `all`, `login` or `pc`. An address that is not there does not answer. `worker/index.js` checks the login and where a request comes from before the address does anything.
- What writes or shows something private is `login`. It takes the token from the login in the request, never from a setting of the server.
- `bun run test:rule` calls every address and every kind of change as three people: without a login, as a friend without rights, and as the owner of the repos. It fails for an address that is not in the table, for one that changes something without a login, and for a new kind of change in `actions.mjs` that it does not know yet.
- `tests/guest.spec.ts` presses every button and key that changes something without a login. Add yours there.
- The workflow `build` runs all of it. A build that fails is not deployed.

If you find a hole: switch the address off first, then fix it. Report it in private, not in an issue.
