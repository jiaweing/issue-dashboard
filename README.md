# Issue dashboard

Every open issue, update and close across all your GitHub repos on one live page. Made for watching what people and coding agents are doing.

**[issues.jiaweing.com](https://issues.jiaweing.com)**: add a GitHub name to the address, like [`/vercel`](https://issues.jiaweing.com/vercel), or several, like `/vercel+withastro`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/desktop-black.png">
  <img src="docs/desktop-light.png" alt="Three panels: repos, latest updates and latest closes" width="100%">
</picture>

<p>
  <img src="docs/issue.png" alt="An issue open next to the lists" width="68.5%" align="top">
  <img src="docs/phone.png" alt="Latest updates on a phone" width="26%" align="top">
</p>

- New updates light up. You choose the colour, how long it stays and how often the page looks.
- Read an issue with its comments and pictures without leaving the page. Each one has its own address.
- The latest comment shows under each issue, and in full when you point at it.
- Click repos to filter, or drag over several. Ctrl and Shift work too, and a click on empty space clears. Open any repo as its own panel.
- Close, reopen, label, assign and rename issues, one or many at once, with an undo after closing. Write comments, open new issues and run failed GitHub Actions again.
- Drag panels, repos and saved boards into your own order. Resize, rename and close panels. Each one has its own order and filters by state, label, repo and person, and keeps them. List, cards, grid or compact.
- Hide a repo, a label or a person with a right click, or show only that one, in one panel or on the whole board. The numbers and stats follow. `Alt` and a click in a filter leaves one out.
- Rules for more than that, in a builder or as text such as `-repo:owner/name label:bug updated:>7d`, with groups and names. Use one in several panels, turn it off for a while, or send it as a link.
- Stats of every issue: opened and closed, closing rate against the period before, what is stuck, how old it is and how long closing takes. Filter by repo, label and period, sort every column, see charts or tables.
- Light, dark and full black.
- Counts visits on issues.jiaweing.com without cookies: the kind of page or link, never a name or a search. Your own copy counts nothing.
- Installs as an app and opens offline. On phones, drawers pull up to full height, lists swipe and rows have a hold menu.

| Key | |
| --- | --- |
| `?` | Every shortcut, with a search |
| `Ctrl K` | Find issues, repos and commands |
| `/` | Filter the panel |
| `J` `K`, `←` `→` | Next and previous card, the panels beside it |
| `Enter`, `Space`, `Esc` | Open, peek, one step back |
| `G` then `R` `U` `C` `S` | Go to repos, updates, closed or stats |
| `X`, `Shift X`, `Ctrl A` | Select one, a range or all |
| `C` `E` `R` | New issue, rename, reply |
| `L` `P` `T` `A` `S` | Labels, priority, type, people, close or reopen |
| `Ctrl C` `O` | Copy the link, open on GitHub |

They all come from one list, `src/lib/keys.ts`. `src/lib/shortcuts.ts` knows nothing about this app.

## Log in with GitHub

On [issues.jiaweing.com](https://issues.jiaweing.com), **Log in** opens the board of your own account and organizations. It asks GitHub every 10 seconds instead of every 30.

- Private repos show after you choose them for the app on GitHub. Your account menu leads there, also later.
- You can change issues and run failed Actions again in the repos that you chose and may write to.
- The app may use only issues, Actions, pull requests (read) and the names of repos. It cannot read code.
- Your browser gets a cookie that scripts cannot read. GitHub's tokens stay sealed on the server, run out after 8 hours and are renewed there.
- **Log out** ends the token at GitHub too.
- Your rules are kept on the server for your other devices, and go with your last login. Without a login they stay in your browser.

## Private repos with a token

Without a login, add a [read-only token](https://github.com/settings/personal-access-tokens/new?name=Issue%20dashboard&issues=read&pull_requests=read&metadata=read) in the settings under Accounts. It stays in your browser and goes only to GitHub.

Without a token GitHub allows 10 searches a minute for each visitor, so the page looks every 30 seconds. With one it looks every 10.

## Change issues

The buttons show up only where you may write:

- **After you log in**, in the repos that you chose for the app.
- **On the page of any name**, with your own [token](https://github.com/settings/personal-access-tokens/new?name=Issue%20dashboard&issues=write&actions=write&pull_requests=read&metadata=read). Give it "Issues: Read and write", and "Actions: Read and write" to run failed workflows again. Your browser sends the changes straight to GitHub.
- **On your own board**, after you log in as its owner, or on each device that opened the private link (see below). The device sends the change to your computer, which makes it with the GitHub login that never leaves it. Visitors see no buttons, and the server turns their requests down.

Changes to many issues go on when you close the page. Only with a token they wait for your next visit. Nothing is done twice.

## Host it yourself

You need [Bun](https://bun.sh) to build.

```sh
git clone https://github.com/jiaweing/issue-dashboard
cd issue-dashboard
bun install
```

### Static files

```sh
VITE_ACCOUNTS=your-name bun run build
```

Put `dist` on any static host and let unknown addresses open `index.html`. The browser of each visitor asks GitHub directly, so there is no server to run. `VITE_ACCOUNTS` is the board on the front page, with `+` between names. Leave it out to start with the name form.

### On your computer

Shows your private repos through the [GitHub CLI](https://cli.github.com), at `http://localhost:4747`. Needs Node 22. It starts again by itself after a crash and writes to `server.log`.

```sh
gh auth login
bun run build
bun run start
```

Settings such as the accounts to show are in [`.env.example`](.env.example). Copy it to `.env`.

### On your computer and everywhere else

A Cloudflare Worker shows what your computer sends it. Your GitHub login stays on the computer, and visitors see only public repos. The free plan is enough.

1. Put your own address in `routes` in [`wrangler.jsonc`](wrangler.jsonc).
2. Deploy and choose two long random keys:
   ```sh
   bun run build
   bunx wrangler deploy
   bunx wrangler secret put PUSH_KEY
   bunx wrangler secret put VIEW_KEY
   ```
3. Put the address and both keys in `.env` and run `bun run start`.
4. Open `https://your-address/#key=VIEW_KEY` once on each of your devices to see private repos and change issues there.

### Log in with GitHub on your own address

Works with the Worker above. Visitors can then log in, and you see your whole board without the private link.

1. [Register a GitHub App](https://github.com/settings/apps/new?name=My%20issue%20dashboard&url=https://your-address&callback_urls[]=https://your-address/api/login/done&setup_url=https://your-address/api/login&setup_on_update=true&public=true&webhook_active=false&issues=write&actions=write&pull_requests=read&metadata=read). The link fills in the form. Replace `your-address` in these fields:

   | Field | Value |
   | --- | --- |
   | Redirect URI | `https://your-address/api/login/done`, without wildcard matching |
   | Setup URL | `https://your-address/api/login`, with "Redirect on update" |
   | Expire user authorization tokens | On |
   | Webhook | Off |
   | Repository permissions | Issues and Actions: Read and write. Pull requests and Metadata: Read-only. |
   | Where it can be installed | Any account, or only yours if nobody else logs in |

2. In [`wrangler.jsonc`](wrangler.jsonc), set `GITHUB_APP` to the last part of the app's address (`github.com/apps/...`), `GITHUB_CLIENT_ID` to its client ID and `OWNER_ID` to the `id` on `https://api.github.com/users/your-name`.
3. Create a client secret under Credentials on the app's page, then deploy:
   ```sh
   bunx wrangler secret put GITHUB_CLIENT_SECRET
   bunx wrangler secret put SESSION_KEY
   bunx wrangler deploy
   ```
   `SESSION_KEY` is a long random key that seals the logins. A new one logs everybody out.

Without these settings the page shows no login, and the token field stays.

## Built with

React, Tailwind CSS, [shadcn/ui](https://ui.shadcn.com), [Vaul](https://github.com/emilkowalski/vaul), [skullet](https://www.npmjs.com/package/skullet) and [ramka](https://www.npmjs.com/package/@ramka/react).

[MIT](LICENSE)