// Runs on your PC. Reads GitHub with the signed-in `gh` account or GITHUB_TOKEN and serves the page on localhost.
// With SITE it also sends the numbers to your Worker, which asks over a socket for single issues and for changes on GitHub.
// The GitHub login never leaves this PC.
// No dependencies. Asks GitHub every 15 seconds while a page is open somewhere, else every 5 minutes.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { check, gitHub, work } from './actions.mjs';
import { openHistory } from './history.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
try { process.loadEnvFile(join(here, '.env')); } catch { /* No file, no settings. */ }
const { PORT: port = '4747', SITE = '', ACCOUNTS = '', GITHUB_TOKEN = '', PUSH_KEY, VIEW_KEY, LOCALAPPDATA = '' } = process.env;
const PORT = Number(port);
const accounts = ACCOUNTS.toLowerCase().split(/[\s,+]+/).filter(Boolean);
const POLL_MS = 15_000;
const QUIET_MS = 5 * 60_000;
const WATCH_MS = 45_000;
const DISCOVER_MS = 10 * 60_000;
const TODAY_MS = 2 * 60_000;
const WEEK_MS = 7 * 86_400_000;
const BEAT_MS = 30_000;
const HISTORY_MS = 60_000;
const SNIPPET = 240;
const GROUP = 16; // repos in one question
const MINE_MS = 5 * 60_000;
const ANSWER_MS = 2_000;
const JOB_MS = 2 * 86_400_000;
const FOLLOW_MS = 5_000;
const MAX_BODY = 900_000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = promisify(execFile);
const dist = join(here, 'dist');
const saved = join(here, 'repos.json');
const jobsFile = join(here, 'jobs.json');
const log = (...parts) => console.error(new Date().toISOString(), ...parts);

// { push, view }: push lets this PC send numbers, view shows private repos on a device.
const keys = !SITE ? null
  : PUSH_KEY && VIEW_KEY ? { push: PUSH_KEY, view: VIEW_KEY }
  : await readFile(join(LOCALAPPDATA, 'issue-dashboard', 'keys.json'), 'utf8').then(JSON.parse, () => null);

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
let lastHistory = 0;
let busy = false;
let following = null;
let limitedUntil = 0; // GitHub wants no questions before this time
let discovering = false;
const extras = new Map(); // issue id -> { at, by, avatar, labels, people, comments, comment }

async function readToken() {
  if (GITHUB_TOKEN) { token = GITHUB_TOKEN; return; }
  const { stdout } = await run('gh', ['auth', 'token'], { windowsHide: true });
  token = stdout.trim();
}

class TooMuch extends Error {}
const limited = () => new Error(`GitHub's limit is reached until ${new Date(limitedUntil).toISOString()}`);
async function gql(query, variables = {}, retry = true) {
  // Asking on during the wait makes it longer.
  if (Date.now() < limitedUntil) throw limited();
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
  const wait = Number(res.headers.get('retry-after')) * 1000;
  // The page shows the time in the clock of its reader.
  const limit = () => {
    limitedUntil = (wait ? Date.now() + wait : Number(res.headers.get('x-ratelimit-reset')) * 1000) || Date.now() + 60_000;
    return limited();
  };
  if (res.status === 429 || (res.status === 403 && (wait || res.headers.get('x-ratelimit-remaining') === '0'))) throw limit();
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const body = await res.json();
  if (!body.data && body.errors?.some((e) => /^RATE_LIMIT/.test(e.type))) throw limit();
  // GitHub leaves out what was too much for it. Half an answer would look like empty lists.
  if (body.errors?.some((e) => e.type === 'RESOURCE_LIMITS_EXCEEDED')) throw new TooMuch('GitHub found the question too big');
  if (!body.data) throw new Error(body.errors?.[0]?.message || 'GitHub sent no data');
  return body.data;
}

const history = await openHistory({ gql, file: join(here, 'history.json'), log });

// The lists show every repo with open issues, or with issue activity in the last week. The stats know all repos.
async function discover() {
  const found = [];
  const every = [];
  let after = null;
  do {
    const { viewer } = await gql(
      `query($after: String) { viewer { repositories(first: 100, after: $after, isArchived: false,
        ownerAffiliations: [OWNER, ORGANIZATION_MEMBER, COLLABORATOR]) {
        pageInfo { hasNextPage endCursor }
        nodes { id nameWithOwner isPrivate owner { login } open: issues(states: OPEN) { totalCount } all: issues { totalCount }
          last: issues(first: 1, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { updatedAt } } } } } }`,
      { after },
    );
    const page = viewer.repositories;
    for (const r of page.nodes) {
      if (accounts.length && !accounts.includes(r.owner.login.toLowerCase())) continue;
      const last = r.last.nodes[0];
      if (last) every.push({ id: r.id, name: r.nameWithOwner, isPrivate: r.isPrivate, open: r.open.totalCount, total: r.all.totalCount, last: last.updatedAt });
      if (r.open.totalCount || (last && Date.now() - Date.parse(last.updatedAt) < WEEK_MS)) found.push(r.id);
    }
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  repos = found;
  await writeFile(saved, JSON.stringify(repos));
  await history.update(every, true);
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

// The same login, for the address of GitHub that changes things.
const github = gitHub(async (path, init) => {
  const go = () => fetch(`https://api.github.com${path}`, {
    ...init,
    headers: { ...init.headers, authorization: `Bearer ${token}`, 'user-agent': 'issue-dashboard' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!token) await readToken();
  const res = await go();
  if (res.status !== 401) return res;
  await readToken();
  return go();
});

// The repos that this login may write to. Nothing else can be changed from the page.
let mine = { at: 0, list: [] };
async function writable() {
  if (Date.now() - mine.at > MINE_MS) {
    // At GitHub's limit the list from before still holds. GitHub itself checks every change.
    const list = await github.ask({ what: 'repos' }).catch((e) => { if (e.wait && mine.at) return null; throw e; });
    if (!list) return mine.list;
    mine = { at: Date.now(), list: list.filter((r) => !accounts.length || accounts.includes(r.name.split('/')[0].toLowerCase())) };
  }
  return mine.list;
}
async function findMine(name) {
  const repo = (await writable()).find((r) => r.name === name);
  if (!repo) throw new Error('This account may not write to this repo.');
  return repo;
}
async function change(task) {
  const repo = await findMine(task.repo);
  const result = await github.write(task);
  // The first issue of a repo brings it on the list, so the page can open it.
  if (task.do === 'create' && !repos.includes(repo.id)) {
    repos.push(repo.id);
    await follow();
  }
  // A new name does not move the time of the issues, so their labels are read again.
  if (task.do === 'renameLabel') for (const extra of extras.values()) if (extra.labels.some((l) => l.name === task.from)) extra.at = '';
  return result;
}

// Jobs are on disk before they start. They go on without the page and after a restart, and the same job never runs twice.
// A finished one keeps only its results, for a page that asks again.
const jobs = new Map(await readFile(jobsFile, 'utf8').then((text) => JSON.parse(text).map((j) => [j.id, j]), () => []));
const ending = new Map(); // job id -> promise of its end
let line = Promise.resolve();
let saving = Promise.resolve();
const saveJobs = () => (saving = saving.then(async () => {
  await writeFile(`${jobsFile}.new`, JSON.stringify([...jobs.values()]));
  await rename(`${jobsFile}.new`, jobsFile);
}).catch((e) => log('jobs:', e.message)));

// One after the other, as GitHub asks for.
function queue(job) {
  line = line.then(async () => {
    await saveJobs();
    await work(job, change, saveJobs);
    Object.assign(job, { done: true, tasks: [] });
    await saveJobs();
    follow();
  }).catch((e) => log('jobs:', e.message)).finally(() => ending.delete(job.id));
  ending.set(job.id, line);
}
function begin({ id, tasks }) {
  if (jobs.has(id)) return jobs.get(id);
  for (const [key, old] of jobs) if (old.done && Date.now() - old.at > JOB_MS) jobs.delete(key);
  const job = { id, at: Date.now(), tasks, results: [] };
  jobs.set(id, job);
  queue(job);
  return job;
}

// Answers a question, or starts a job. A long job answers with what is done so far, and the page asks again.
async function act(body) {
  const wanted = check(body);
  if (!wanted) return { status: 400 };
  try {
    if (wanted.job) {
      const job = begin(wanted.job);
      await Promise.race([ending.get(job.id), sleep(ANSWER_MS)]);
      return { status: 200, body: JSON.stringify({ results: job.results }) };
    }
    const { ask } = wanted;
    if (ask.repo) await findMine(ask.repo);
    return { status: 200, body: JSON.stringify(ask.what === 'repos' ? await writable() : await github.ask(ask)) };
  } catch (e) {
    log('ask:', e.message);
    return { status: 422, body: JSON.stringify({ error: e.message }) };
  }
}

const near = (a, b) => a && b && Math.abs(Date.parse(a) - Date.parse(b)) < 5_000;

function toItem(repo, n) {
  const what =
    n.state === 'CLOSED' && near(n.closedAt, n.updatedAt) ? 'closed'
    : near(n.createdAt, n.updatedAt) ? 'opened'
    : 'updated';
  const { by = '', avatar = '', labels = [], people = [], comments = 0, comment = null } = extras.get(n.id) ?? {};
  return { repo, number: n.number, title: n.title, url: n.url, state: n.state, what, createdAt: n.createdAt, updatedAt: n.updatedAt, closedAt: n.closedAt, by, avatar, labels, people, comments, comment };
}

const tags = (labels) => (labels?.nodes ?? []).map((l) => ({ name: l.name, color: l.color }));
const logins = (people) => (people?.nodes ?? []).map((p) => p.login);
// The picture's address without the part that is the same for everybody.
const pathIn = (url) => /^https:\/\/avatars\.githubusercontent\.com\/([\w/]+)/.exec(url)?.[1] ?? '';
const who = (author) => ({ by: author?.login ?? 'ghost', avatar: pathIn(author?.avatarUrl) });

// Labels and the newest comment. Only for issues that are new or changed, so it costs almost nothing.
async function readExtras(issues) {
  const all = new Map(issues.map((n) => [n.id, n.updatedAt]));
  for (const id of extras.keys()) if (!all.has(id)) extras.delete(id);
  const ids = [...all].filter(([id, at]) => extras.get(id)?.at !== at).map(([id]) => id);
  const parts = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  const next = async () => {
    for (let part = parts.shift(); part; part = parts.shift()) {
      const { nodes } = await gql(
        `query($ids: [ID!]!) { nodes(ids: $ids) { ... on Issue { id author { login avatarUrl } labels(first: 10) { nodes { name color } } assignees(first: 10) { nodes { login } }
          comments(last: 1) { totalCount nodes { author { login avatarUrl } createdAt bodyText } } } } }`,
        { ids: part },
      );
      for (const n of nodes) {
        if (!n?.id) continue;
        const c = n.comments.nodes[0];
        const text = c?.bodyText.replace(/\s+/g, ' ').trim() || 'Attachment';
        extras.set(n.id, {
          at: all.get(n.id),
          ...who(n.author),
          labels: tags(n.labels),
          people: logins(n.assignees),
          comments: n.comments.totalCount,
          comment: c ? { ...who(c.author), at: c.createdAt, text: text.length > SNIPPET ? `${text.slice(0, SNIPPET)}…` : text } : null,
        });
      }
    }
  };
  await Promise.all([next(), next(), next()]);
}

// GitHub's own HTML without the notes it keeps for its own scripts.
const bare = (html) => html.replace(/<[a-z][^>]*>/gi, (tag) => tag.replace(/ data-[\w-]+="[^"]*"/g, ''));

// One issue with its newest comments, or with older ones before a cursor. Only repos on the list.
async function readIssue({ repo, number, before }) {
  if (!state?.repos.some((r) => r.name === repo)) return { status: 404 };
  const [owner, name] = repo.split('/');
  try {
    const { repository } = await gql(
      `query($owner: String!, $name: String!, $number: Int!, $before: String) { repository(owner: $owner, name: $name) { issue(number: $number) {
        title url state createdAt closedAt bodyHTML author { login avatarUrl } labels(first: 20) { nodes { name color } } assignees(first: 10) { nodes { login } }
        comments(last: 30, before: $before) { totalCount pageInfo { hasPreviousPage startCursor }
          nodes { id author { login avatarUrl } createdAt url bodyHTML } } } } }`,
      { owner, name, number: Number(number), before: before || null },
    );
    const n = repository?.issue;
    if (!n) return { status: 404 };
    return {
      status: 200,
      body: JSON.stringify({
        title: n.title, url: n.url, state: n.state, ...who(n.author), createdAt: n.createdAt, closedAt: n.closedAt, html: bare(n.bodyHTML), labels: tags(n.labels), people: logins(n.assignees),
        total: n.comments.totalCount,
        before: n.comments.pageInfo.hasPreviousPage ? n.comments.pageInfo.startCursor : null,
        comments: n.comments.nodes.map((c) => ({ id: c.id, ...who(c.author), at: c.createdAt, url: c.url, html: bare(c.bodyHTML) })),
      }),
    };
  } catch (e) {
    log('issue:', e.message);
    return { status: 502 };
  }
}

// What the lists need of some repos. Too much for GitHub at once: then in halves.
async function readRepos(ids) {
  try {
    const { nodes } = await gql(
      `query($ids: [ID!]!) {
        nodes(ids: $ids) { ... on Repository { id nameWithOwner url isPrivate owner { avatarUrl } all: issues { totalCount }
          open: issues(states: OPEN) { totalCount }
          recent: issues(first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ...I } }
          closed: issues(first: 30, states: CLOSED, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ...I } } } } }
      fragment I on Issue { id number title url state createdAt updatedAt closedAt }`,
      { ids },
    );
    return nodes;
  } catch (e) {
    if (!(e instanceof TooMuch) || ids.length === 1) throw e;
    const half = Math.ceil(ids.length / 2);
    return [...await readRepos(ids.slice(0, half)), ...await readRepos(ids.slice(half))];
  }
}

async function poll() {
  lastPoll = Date.now();
  discoverSoon();
  if (!repos.length) return;
  try {
    const groups = Array.from({ length: Math.ceil(repos.length / GROUP) }, (_, i) => repos.slice(i * GROUP, i * GROUP + GROUP));
    const list = (await Promise.all(groups.map(readRepos))).flat().filter((r) => r?.open && r.recent?.nodes && r.closed?.nodes);
    if (Date.now() - lastToday > TODAY_MS) {
      await countToday(list.map((r) => r.nameWithOwner)).catch((e) => log('today:', e.message));
    }
    await readExtras(list.flatMap((r) => [...r.recent.nodes, ...r.closed.nodes]).filter(Boolean)).catch((e) => log('comments:', e.message));
    const items = (key) => list.flatMap((r) => r[key].nodes.filter(Boolean).map((n) => toItem(r.nameWithOwner, n)));
    state = {
      repos: list
        .map((r) => ({ name: r.nameWithOwner, url: r.url, picture: pathIn(r.owner.avatarUrl), isPrivate: r.isPrivate, open: r.open.totalCount, updatedAt: r.recent.nodes[0]?.updatedAt || '', ...(today[r.nameWithOwner] || { opened: 0, closed: 0 }) }))
        .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name)),
      updates: items('recent').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      closed: items('closed').sort((a, b) => b.closedAt.localeCompare(a.closedAt)),
    };
    // Beside the polls: a long read must not hold up the lists.
    history.update(list.map((r) => ({ id: r.id, name: r.nameWithOwner, isPrivate: r.isPrivate, open: r.open.totalCount, total: r.all.totalCount, last: r.recent.nodes[0]?.updatedAt })))
      .catch((e) => log('history:', e.message));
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

// Two texts: one for your own devices, one with public repos only. Sent when they changed, at most once a minute.
async function sendHistory(has) {
  const { texts } = history;
  if (!texts || Date.now() - lastHistory < HISTORY_MS) return;
  for (const who of ['open', 'all']) {
    if (has[who] === texts.v[who]) continue;
    lastHistory = Date.now();
    const res = await fetch(`${SITE}/api/history?for=${who}&v=${texts.v[who]}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${keys.push}`, 'content-type': 'text/plain' },
      body: texts[who],
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`site answered ${res.status} to the history`);
  }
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
    await sendHistory(answer.h ?? {});
    if (siteDown) log('site: back');
    siteDown = false;
  } catch (e) {
    siteWatched = false;
    if (!siteDown) log('site:', e.message);
    siteDown = true;
  }
}

// Keeps a socket to the Worker open, so the page can ask for one issue at any time.
function listen(wait = 2_000) {
  if (!keys) return;
  const socket = new WebSocket(`${SITE.replace('http', 'ws')}/api/live`, { headers: { authorization: `Bearer ${keys.push}` } });
  let heard = Date.now();
  let over = false;
  const beat = setInterval(() => {
    if (Date.now() - heard > 2.5 * BEAT_MS) return end();
    if (socket.readyState === WebSocket.OPEN) socket.send('ping');
  }, BEAT_MS);
  function end() {
    if (over) return;
    over = true;
    clearInterval(beat);
    socket.close();
    setTimeout(listen, wait, Math.min(wait * 2, 60_000));
  }
  socket.onopen = () => { heard = Date.now(); wait = 2_000; };
  socket.onclose = end;
  socket.onerror = end;
  socket.onmessage = async ({ data }) => {
    heard = Date.now();
    if (data === 'pong') return;
    const question = JSON.parse(data);
    const answer = question.do ? await act(question.do) : await readIssue(question);
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: question.id, ...answer }));
  };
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

// After a change the lists follow at once, not at the next turn. Changes right after each other share one read.
const follow = () => (following ??= readAgain());
async function readAgain() {
  while (busy || Date.now() - lastPoll < FOLLOW_MS) await sleep(200);
  busy = true;
  following = null;
  try {
    await poll();
    await sync(true);
  } finally {
    busy = false;
  }
}

async function readBody(req) {
  let text = '';
  for await (const part of req.setEncoding('utf8')) if ((text += part).length > MAX_BODY) return null;
  try { return JSON.parse(text); } catch { return null; }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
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
    return res.end(JSON.stringify({ ...meta, h: history.texts?.v.all, phone: keys ? `${SITE}/#key=${keys.view}` : undefined, state: same || !state ? undefined : state }));
  }
  if (url.pathname === '/api/issue') {
    const { status, body } = await readIssue(Object.fromEntries(url.searchParams));
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(body ?? '{"ok":false}');
  }
  if (url.pathname === '/api/do' && req.method === 'POST') {
    // A page of another website can send here too, but not under this address.
    const isOwn = req.headers.origin === `http://${req.headers.host}` && /^application\/json\b/.test(req.headers['content-type'] ?? '');
    const { status, body } = isOwn ? await act(await readBody(req)) : { status: 403 };
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(body ?? '{"ok":false}');
  }
  if (url.pathname === '/api/history' && history.texts) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(history.texts.all);
  }
  if (url.pathname.startsWith('/api/')) return res.writeHead(404).end();
  // Every address without a file ending is the page itself.
  const name = /\.(html|js|css|svg|png|webmanifest)$/.test(url.pathname) ? url.pathname : 'index.html';
  const file = normalize(join(dist, name));
  const body = file.startsWith(dist + sep) ? await readFile(file).catch(() => null) : null;
  if (!body) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  res.end(body);
}).on('error', (e) => {
  log(e.message);
  process.exit(e.code === 'EADDRINUSE' ? 0 : 1);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`http://localhost:${PORT}`);
  turn();
  listen();
  for (const job of jobs.values()) if (!job.done) queue(job);
  setInterval(turn, POLL_MS);
});
