<p align="center">
  <a href="https://issues.jiaweing.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/banner-dark.png">
      <img src="docs/pictures/banner-light.png" alt="Issue dashboard: a live board of GitHub issues for any account. Three panels of the board, with repos, latest updates and latest closes" width="100%">
    </picture>
  </a>
</p>

# Issue dashboard

Every open issue, update and close across all your GitHub repos, on one live page. Made for people who look after many repos and want to see what people and coding agents are doing right now.

**[Open issues.jiaweing.com](https://issues.jiaweing.com)** and add a GitHub name to the address, like [`/vercel`](https://issues.jiaweing.com/vercel), or several, like [`/vercel+withastro`](https://issues.jiaweing.com/vercel+withastro). It is free and needs no account.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/desktop-dark.png">
  <img src="docs/pictures/desktop-light.png" alt="The board on a computer: repos, latest updates and latest closes, with the newest ones lit up" width="100%">
</picture>

## What it does

- **Live.** New updates light up by themselves, in a colour that you choose.
- **Read without leaving.** An issue opens next to the lists with its comments and pictures, and has its own address.
- **Change things in place.** Close, reopen, label, assign, rename and comment, on one issue or many, with an undo after closing. Open new issues and run failed GitHub Actions again.
- **Your own layout.** Drag, resize and rename panels, and open any repo as its own panel. Show them as a list, cards, a grid or compact.
- **Only what matters.** Click repos to filter, hide a repo, label or person with a right click, or [write a rule](docs/rules.md) such as `-repo:owner/name label:bug updated:>7d`.
- **Stats.** What was opened and closed, what is stuck, how old it is and how long closing takes.
- **Keyboard first.** Everything has a key. Press `?` on the board, or see [all shortcuts](docs/shortcuts.md).
- **On your phone too.** Drawers pull up, lists swipe and rows have a hold menu. It installs as an app and opens offline.
- **Light, dark and full black.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/issue-dark.png">
  <img src="docs/pictures/issue-light.png" alt="An issue with its labels, text and comments, open next to the lists" width="49%">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/stats-dark.png">
  <img src="docs/pictures/stats-light.png" alt="Stats of seven days: opened and closed, closing rate, age of open issues and time to close" width="49%">
</picture>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/phone-list-dark.png">
    <img src="docs/pictures/phone-list-light.png" alt="Latest updates on a phone" width="32%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/phone-issue-dark.png">
    <img src="docs/pictures/phone-issue-light.png" alt="An issue in a drawer on a phone" width="32%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/phone-stats-dark.png">
    <img src="docs/pictures/phone-stats-light.png" alt="Stats on a phone" width="32%">
  </picture>
</p>

## Log in with GitHub

Public repos need no login. **Log in** uses your own GitHub account and opens the board of your account and organizations. It then looks every 10 seconds instead of every 30.

- **Private repos** show after you choose them for the app on GitHub. Your account menu leads there, also later.
- **You can change issues** and run failed Actions again in the repos that you chose and may write to. Every change is made with your own login, and GitHub decides what it may do. Without a login each button asks for one.
- **It cannot read your code.** The app may use only issues, Actions, pull requests (read) and the names of repos.
- **Your login stays safe.** Your browser gets a cookie that scripts cannot read. GitHub's tokens stay sealed on the server, run out after 8 hours and are renewed there. **Log out** ends the token at GitHub too.
- **Your rules** are kept for your other devices, and go with your last login. Without a login they stay in your browser.

<details>
<summary><b>Use a token instead of a login</b></summary>
<br>

Add a token in the settings under Accounts. It stays in your browser and goes only to GitHub.

- **To see private repos**, make a [read-only token](https://github.com/settings/personal-access-tokens/new?name=Issue%20dashboard&issues=read&pull_requests=read&metadata=read).
- **To change issues too**, make a [token that may write](https://github.com/settings/personal-access-tokens/new?name=Issue%20dashboard&issues=write&actions=write&pull_requests=read&metadata=read), with "Issues: Read and write", and "Actions: Read and write" to run failed workflows again.

Without a token GitHub allows 10 searches a minute for each visitor, so the page looks every 30 seconds. With one it looks every 10.

Changes to many issues go on when you close the page. Only with a token they wait for your next visit. Nothing is done twice.

</details>

<details>
<summary><b>What the site counts</b></summary>
<br>

issues.jiaweing.com counts visits without cookies: the kind of page or link, never a name or a search. Your own copy counts nothing.

</details>

## Run your own copy

You need [Bun](https://bun.sh).

```sh
git clone https://github.com/jiaweing/issue-dashboard
cd issue-dashboard
bun install
```

**As a website.** Put `dist` on any static host and let unknown addresses open `index.html`. The browser of each visitor asks GitHub directly, so there is no server to run.

```sh
VITE_ACCOUNTS=your-name bun run build
```

**On your computer, with your private repos.** Needs Node 22 and the [GitHub CLI](https://cli.github.com). Then open `http://localhost:4747`.

```sh
gh auth login
bun run build
bun run start
```

[More about hosting](docs/hosting.md): several accounts, your own address on Cloudflare, and a login for your visitors.

## Built with

React, Tailwind CSS, [shadcn/ui](https://ui.shadcn.com), [Vaul](https://github.com/emilkowalski/vaul), [skullet](https://www.npmjs.com/package/skullet) and [ramka](https://www.npmjs.com/package/@ramka/react).

The pictures on this page are the live site. [`docs/pictures/make.mjs`](docs/pictures/make.mjs) takes them, and the name in the banner is one setting of the [pictures workflow](.github/workflows/pictures.yml).

[MIT](LICENSE)
