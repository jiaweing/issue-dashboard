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
- Move, resize and close panels. Each one has its own order and filters by state, label, repo and person, and keeps them. List, cards, grid or compact.
- Stats of every issue: opened and closed, closing rate against the period before, what is stuck, how old it is and how long closing takes. Filter by repo, label and period, sort every column, see charts or tables.
- Light, dark and full black.
- Installs as an app and opens offline. On phones, drawers pull up to full height, lists swipe and rows have a hold menu.

| Key | |
| --- | --- |
| `Ctrl K` or `/` | Find issues, repos and commands |
| `J` `K` | Next and previous issue |
| `Ctrl A` | Select all |
| `Esc` | Close or clear |

## Private repos

Add a [read-only token](https://github.com/settings/personal-access-tokens/new?name=Issue%20dashboard&issues=read&pull_requests=read&metadata=read) in the settings under Accounts. It stays in your browser and goes only to GitHub.

Without a token GitHub allows 10 searches a minute for each visitor, so the page looks every 30 seconds. With one it looks every 10.

## Change issues

The buttons show up only where you may write:

- **On the page of any name**, with your own [token](https://github.com/settings/personal-access-tokens/new?name=Issue%20dashboard&issues=write&actions=write&pull_requests=read&metadata=read). Give it "Issues: Read and write", and "Actions: Read and write" to run failed workflows again. Your browser sends the changes straight to GitHub.
- **On your own board**, on each device that opened the private link (see below). The device sends the change to your computer, which makes it with the GitHub login that never leaves it. Visitors see no buttons, and the server turns their requests down.

Changes to many issues go on when you close the page on your own board, and after the next visit on the page of a name. Nothing is done twice.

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

## Built with

React, Tailwind CSS, [shadcn/ui](https://ui.shadcn.com), [Vaul](https://github.com/emilkowalski/vaul), [skullet](https://www.npmjs.com/package/skullet) and [ramka](https://www.npmjs.com/package/@ramka/react).

[MIT](LICENSE)