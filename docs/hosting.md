# Hosting

Three ways to run your own copy, from the smallest to the one with your own address. Start with this:

```sh
git clone https://github.com/jiaweing/issue-dashboard
cd issue-dashboard
bun install
```

You need [Bun](https://bun.sh) to build.

## Static files

```sh
VITE_ACCOUNTS=your-name bun run build
```

Put `dist` on any static host and let unknown addresses open `index.html`. The browser of each visitor asks GitHub directly, so there is no server to run. `VITE_ACCOUNTS` is the board on the front page, with `+` between names. Leave it out to start with the name form.

## On your computer

Shows your private repos through the [GitHub CLI](https://cli.github.com), at `http://localhost:4747`. Needs Node 22. It starts again by itself after a crash and writes to `server.log`.

```sh
gh auth login
bun run build
bun run start
```

Settings such as the accounts to show are in [`.env.example`](../.env.example). Copy it to `.env`.

## On your computer and everywhere else

A Cloudflare Worker shows what your computer sends it. That is only public repos, for you too, and nobody can change anything through your computer. To see private repos and change issues there, set up the login below. The free plan is enough.

1. Put your own address in `routes` in [`wrangler.jsonc`](../wrangler.jsonc).
2. Deploy and choose a long random key:
   ```sh
   bun run build
   bunx wrangler deploy
   bunx wrangler secret put PUSH_KEY
   ```
3. Make a [token without any scope](https://github.com/settings/tokens/new?description=Issue%20dashboard). It can read public repos and nothing else.
4. Put the address, the key and this token in `.env` and run `bun run start`.

## Log in with GitHub on your own address

Works with the Worker above. Everybody logs in with their own GitHub account, you too. They see the private repos that they chose, and change what GitHub lets them.

1. [Register a GitHub App](https://github.com/settings/apps/new?name=My%20issue%20dashboard&url=https://your-address&callback_urls[]=https://your-address/api/login/done&setup_url=https://your-address/api/login&setup_on_update=true&public=true&webhook_active=false&issues=write&actions=write&pull_requests=read&metadata=read). The link fills in the form. Replace `your-address` in these fields:

   | Field | Value |
   | --- | --- |
   | Redirect URI | `https://your-address/api/login/done`, without wildcard matching |
   | Setup URL | `https://your-address/api/login`, with "Redirect on update" |
   | Expire user authorization tokens | On |
   | Webhook | Off |
   | Repository permissions | Issues and Actions: Read and write. Pull requests and Metadata: Read-only. |
   | Where it can be installed | Any account, or only yours if nobody else logs in |

2. In [`wrangler.jsonc`](../wrangler.jsonc), set `GITHUB_APP` to the last part of the app's address (`github.com/apps/...`), `GITHUB_CLIENT_ID` to its client ID and, if an older copy of yours kept rules on the server, `OWNER_ID` to the `id` on `https://api.github.com/users/your-name`.
3. Create a client secret under Credentials on the app's page, then deploy:
   ```sh
   bunx wrangler secret put GITHUB_CLIENT_SECRET
   bunx wrangler secret put SESSION_KEY
   bunx wrangler deploy
   ```
   `SESSION_KEY` is a long random key that seals the logins. A new one logs everybody out.

Without these settings the page shows no login, and the token field stays. Who may call which address is in [`worker/routes.js`](../worker/routes.js).
