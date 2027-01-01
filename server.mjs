// Runs on the PC. Reads GitHub with the signed-in `gh` account, serves the page on localhost,
// and sends the numbers to the Worker. The GitHub login never leaves this PC.
// No dependencies. Asks GitHub every 15 seconds while a page is open somewhere, else every 5 minutes.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const PORT = Number(process.env.PORT || 4747);
const SITE = 'https://issues.jiaweing.com';
const POLL_MS = 15_000;
const QUIET_MS = 5 * 60_000;
const WATCH_MS = 45_000;
const DISCOVER_MS = 10 * 60_000;
const TODAY_MS = 2 * 60_000;
const WEEK_MS = 7 * 86_400_000;
const run = promisify(execFile);
const here = fileURLToPath(new URL('.', import.meta.url));
const dist = join(here, 'dist');
const saved = join(here, 'repos.json');
const log = (...parts) => console.error(new Date().toISOString(), ...parts);

// { push, view }: push lets this PC send numbers, view shows private repos on a device.
const keys = await readFile(join(process.env.LOCALAPPDATA, 'issue-dashboard', 'keys.json'), 'utf8').then(JSON.parse, () => null);

let token = '';
let repos = await readFile(saved, 'utf8').then(JSON.parse, () => []); // node ids
let today = {}; // repo name -> { opened, closed }
let state = null; // { repos, updates, closed }
let meta = { at: null, error: null, v: '' };
let lastDiscover = 0;
let lastToday = 0;
let lastPoll = 0;
let lastLocal = 0;
let siteWatched = false;
let siteHas = '';
let siteDown = false;
let busy = false;
let discovering = false;

async function readToken() {
  const { stdout } = await run('gh', ['auth', 'token'], { windowsHide: true });
  token = stdout.trim();
}

async function gql(query, variables = {}, retry = true) {
  if (!token) await readToken();
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'issue-dashboard' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401 && retry) {
    await readToken();
    return gql(query, variables, false);
  }
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const body = await res.json();
  if (!body.data) throw new Error(body.errors?.[0]?.message || 'GitHub sent no data');
  return body.data;
}

// Every repo with open issues, or with issue activity in the last week.
async function discover() {
  const found = [];
  let after = null;
  do {
    const { viewer } = await gql(
      `query($after: String) { viewer { repositories(first: 100, after: $after, isArchived: false,
        ownerAffiliations: [OWNER, ORGANIZATION_MEMBER, COLLABORATOR]) {
        pageInfo { hasNextPage endCursor }
        nodes { id open: issues(states: OPEN) { totalCount }
          last: issues(first: 1, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { updatedAt } } } } } }`,
      { after },
    );
    const page = viewer.repositories;
    for (const r of page.nodes) {
      const last = r.last.nodes[0];
      if (r.open.totalCount || (last && Date.now() - Date.parse(last.updatedAt) < WEEK_MS)) found.push(r.id);
    }
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  repos = found;
  await writeFile(saved, JSON.stringify(repos));
}

// Slow (every repo is asked), so it runs beside the polls and its result is kept on disk.
function discoverSoon() {
  if (discovering || Date.now() - lastDiscover < DISCOVER_MS) return;
  discovering = true;
  lastDiscover = Date.now();
  discover()
    .catch((e) => log('repos:', e.message))
    .finally(() => { discovering = false; });
}

async function countToday(names) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const since = midnight.toISOString().slice(0, 19) + 'Z';
  const parts = names.flatMap((name, i) => [
    `o${i}: search(type: ISSUE, query: "repo:${name} is:issue created:>=${since}") { issueCount }`,
    `c${i}: search(type: ISSUE, query: "repo:${name} is:issue closed:>=${since}") { issueCount }`,
  ]);
  const data = await gql(`{ ${parts.join('\n')} }`);
  today = Object.fromEntries(
    names.map((name, i) => [name, { opened: data[`o${i}`]?.issueCount ?? 0, closed: data[`c${i}`]?.issueCount ?? 0 }]),
  );
  lastToday = Date.now();
}

const near = (a, b) => a && b && Math.abs(Date.parse(a) - Date.parse(b)) < 5_000;

function toItem(repo, n) {
  const what =
    n.state === 'CLOSED' && near(n.closedAt, n.updatedAt) ? 'closed'
    : near(n.createdAt, n.updatedAt) ? 'opened'
    : 'updated';
  return { repo, number: n.number, title: n.title, url: n.url, state: n.state, what, updatedAt: n.updatedAt, closedAt: n.closedAt };
}

async function poll() {
  lastPoll = Date.now();
  discoverSoon();
  if (!repos.length) return;
  try {
    const data = await gql(
      `query($ids: [ID!]!) {
        nodes(ids: $ids) { ... on Repository { nameWithOwner url isPrivate
          open: issues(states: OPEN) { totalCount }
          recent: issues(first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ...I } }
          closed: issues(first: 30, states: CLOSED, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ...I } } } } }
      fragment I on Issue { number title url state createdAt updatedAt closedAt }`,
      { ids: repos },
    );
    const list = data.nodes.filter((r) => r?.open && r.recent?.nodes && r.closed?.nodes);
    if (Date.now() - lastToday > TODAY_MS) {
      await countToday(list.map((r) => r.nameWithOwner)).catch((e) => log('today:', e.message));
    }
    const items = (key) => list.flatMap((r) => r[key].nodes.filter(Boolean).map((n) => toItem(r.nameWithOwner, n)));
    state = {
      repos: list
        .map((r) => ({ name: r.nameWithOwner, url: r.url, isPrivate: r.isPrivate, open: r.open.totalCount, updatedAt: r.recent.nodes[0]?.updatedAt || '', ...(today[r.nameWithOwner] || { opened: 0, closed: 0 }) }))
        .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name)),
      updates: items('recent').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      closed: items('closed').sort((a, b) => b.closedAt.localeCompare(a.closedAt)),
    };
    meta = { at: new Date().toISOString(), error: null, v: createHash('sha256').update(JSON.stringify(state)).digest('hex').slice(0, 16) };
  } catch (e) {
    log(e.message);
    meta = { ...meta, error: e.message };
  }
}

async function send(body) {
  const res = await fetch(`${SITE}/api/push`, {
    method: 'POST',
    headers: { authorization: `Bearer ${keys.push}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`site answered ${res.status}`);
  return res.json();
}

async function sync(polled) {
  if (!keys) return;
  try {
    let answer;
    if (!polled || !state) answer = await send({ idle: true });
    else {
      answer = await send(siteHas === meta.v ? meta : { ...meta, state });
      if (answer.need) answer = await send({ ...meta, state });
      siteHas = meta.v;
    }
    siteWatched = answer.watching;
    if (siteDown) log('site: back');
    siteDown = false;
  } catch (e) {
    siteWatched = false;
    if (!siteDown) log('site:', e.message);
    siteDown = true;
  }
}

async function turn() {
  if (busy) return;
  busy = true;
  try {
    const before = siteWatched;
    const due = () => siteWatched || Date.now() - lastLocal < WATCH_MS || Date.now() - lastPoll > QUIET_MS;
    let polled = false;
    if (due()) { await poll(); polled = true; }
    await sync(polled);
    // Somebody just opened the site: fetch new numbers now, not at the next turn.
    if (!polled && !before && siteWatched) { await poll(); await sync(true); }
  } finally {
    busy = false;
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
createServer(async (req, res) => {
  // Only this PC, and only under its own name, so other websites can't read it.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return res.writeHead(403).end();
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/api/state') {
    const opened = Date.now() - lastLocal > WATCH_MS;
    lastLocal = Date.now();
    if (opened) turn();
    const same = url.searchParams.get('v') === meta.v;
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ ...meta, phone: keys ? `${SITE}/#key=${keys.view}` : undefined, state: same || !state ? undefined : state }));
  }
  const name = ['/', '/updates', '/closed'].includes(url.pathname) ? 'index.html' : url.pathname;
  const file = normalize(join(dist, name));
  const body = file.startsWith(dist + sep) ? await readFile(file).catch(() => null) : null;
  if (!body) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  res.end(body);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`http://localhost:${PORT}`);
  turn();
  setInterval(turn, POLL_MS);
});
