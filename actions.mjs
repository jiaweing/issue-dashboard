// Everything the page may change on GitHub, in one list. On the site the Worker runs it with the login of who asks, and
// the browser for somebody with a token of their own. Only the page on your own computer uses the login that is there.
// `check` turns down whatever is not on the list.

const MAX_TASKS = 300;
const LONGEST_WAIT = 90_000;
// As long as GitHub allows.
const LONGEST_TEXT = 65_536;
const isText = (max, min = 1) => (v) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const isNumber = (v) => Number.isSafeInteger(v) && v > 0;
const isNames = (v) => Array.isArray(v) && v.length <= 50 && v.every(isText(100));
// A part made of dots would lead to another address.
const isRepo = (v) => typeof v === 'string' && /^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(v) && v.split('/').every((part) => !/^\.+$/.test(part));
const isReason = (v) => ['completed', 'not_planned', 'duplicate'].includes(v);

const issue = { repo: isRepo, number: isNumber };
const WRITES = {
  close: { ...issue, reason: isReason, of: (v) => v === undefined || isNumber(v) },
  reopen: issue,
  comment: { ...issue, body: isText(LONGEST_TEXT) },
  editComment: { ...issue, comment: isNumber, body: isText(LONGEST_TEXT) },
  deleteComment: { ...issue, comment: isNumber },
  title: { ...issue, title: isText(256) },
  // `mark` is the one of the text that was changed.
  body: { ...issue, body: isText(LONGEST_TEXT, 0), mark: isText(20) },
  labels: { ...issue, add: isNames, remove: isNames },
  people: { ...issue, add: isNames, remove: isNames },
  create: { repo: isRepo, title: isText(256), body: isText(LONGEST_TEXT, 0), labels: isNames, people: isNames },
  rerun: { repo: isRepo, run: isNumber },
  // In every issue of the repo.
  renameLabel: { repo: isRepo, from: isText(100), to: isText(50) },
};
const ASKS = {
  me: {},
  repos: {},
  options: { repo: isRepo },
  runs: { repo: isRepo },
  comment: { ...issue, comment: isNumber },
  body: issue,
  // A text as GitHub shows it.
  preview: { repo: isRepo, text: isText(LONGEST_TEXT) },
  // Issues and pull requests, the latest ones or those with these words.
  refs: { repo: isRepo, words: isText(100, 0) },
  templates: { repo: isRepo },
};
// So that the tests forget none.
export const TASKS = Object.keys(WRITES);
export const QUESTIONS = Object.keys(ASKS);
// Doing one of these twice leaves two of them.
const ONCE = ['comment', 'create', 'rerun'];

// Tells whether two texts are the same, without sending both.
export function markOf(text) {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x1000193);
    b = Math.imul(b + text.charCodeAt(i), 0x5bd1e995) ^ (b >>> 13);
  }
  return `${text.length.toString(36)}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`.slice(0, 20);
}

function clean(shapes, name, from) {
  if (typeof name !== 'string' || !Object.hasOwn(shapes, name)) return null;
  const to = {};
  for (const [key, fits] of Object.entries(shapes[name])) {
    if (!fits(from[key])) return null;
    if (from[key] !== undefined) to[key] = from[key];
  }
  return to;
}

function cleanTask(task) {
  const to = task && typeof task === 'object' && clean(WRITES, task.do, task);
  if (!to) return null;
  if (task.do === 'close' && ((to.reason === 'duplicate') !== (to.of !== undefined) || to.of === to.number)) return null;
  return { do: task.do, ...to };
}

// A question ({ ask }) or a job ({ id, tasks }), without anything that does not belong there. Null for everything else.
export function check(body) {
  if (!body || typeof body !== 'object') return null;
  const { ask, id, tasks } = body;
  if (ask) {
    const to = clean(ASKS, ask.what, ask);
    return to && { ask: { what: ask.what, ...to } };
  }
  if (typeof id !== 'string' || !/^[\da-f-]{36}$/.test(id) || !Array.isArray(tasks) || !tasks.length || tasks.length > MAX_TASKS) return null;
  const cleaned = tasks.map(cleanTask);
  return cleaned.every(Boolean) ? { job: { id, tasks: cleaned } } : null;
}

class Refused extends Error {
  constructor(text, status, wait) {
    super(text);
    this.status = status;
    this.wait = wait;
  }
}

function reasonFor(status, message, path, isApp) {
  const needs = path.includes('/actions/') ? 'Actions' : 'Issues';
  if (status === 401) return 'GitHub refused the login.';
  if (status === 403 && isApp && /integration/i.test(message)) return 'This app was not given that repo, or you may not do that there.';
  if (status === 403 && /access token|integration/i.test(message)) return `This token may not do that. It needs "${needs}: Read and write" on GitHub.`;
  if (status === 404) return 'GitHub did not find it, or this account may not change it.';
  if (status >= 500) return 'GitHub is not answering.';
  return `GitHub refused it: ${message || status}`;
}

// `send(path, init)` asks api.github.com with the login of the caller. The login of a GitHub App reaches only the repos it was given.
export function gitHub(send, { isApp = false } = {}) {
  let user = null;

  async function call(method, path, body, read = 'json') {
    let res;
    try {
      res = await send(path, { method, headers: { accept: 'application/vnd.github+json', ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
    } catch {
      const unclear = method === 'POST' && /\/(comments|issues|rerun-failed-jobs)$/.test(path);
      throw new Refused(unclear ? 'GitHub did not answer, so it may have happened or not. Look before you try again.' : 'GitHub is not answering.', 0);
    }
    if (res.ok && read === 'text') return res.text();
    const data = await res.json().catch(() => null);
    if (res.ok) return data;
    const isLimit = res.status === 429 || (res.status === 403 && (res.headers.has('retry-after') || res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(data?.message ?? '')));
    if (!isLimit) throw new Refused(reasonFor(res.status, data?.message ?? '', path, isApp), res.status);
    const after = Number(res.headers.get('retry-after')) * 1000;
    const reset = res.headers.get('x-ratelimit-remaining') === '0' ? Number(res.headers.get('x-ratelimit-reset')) * 1000 - Date.now() : 0;
    throw new Refused("GitHub's limit is reached. Try again later.", res.status, Math.max(after || reset || 60_000, 1_000));
  }
  async function graph(query, variables) {
    const body = await call('POST', '/graphql', { query, variables });
    if (body?.errors?.length) throw new Refused(reasonFor(body.errors[0].type === 'FORBIDDEN' ? 403 : 422, body.errors[0].message, '/issues/', isApp), 422);
    return body.data;
  }

  const at = (t) => `/repos/${t.repo}/issues/${t.number}`;
  const readMe = async () => (user ??= await call('GET', '/user'));
  const me = async () => (await readMe()).login;
  // Everything up to a page that is not full.
  async function pages(path, most, listIn = (data) => data) {
    const found = [];
    for (let page = 1; page <= most; page++) {
      const list = listIn(await call('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`));
      found.push(...list);
      if (list.length < 100) break;
    }
    return found;
  }
  async function givenRepos() {
    const places = await pages('/user/installations', 1, (data) => data.installations);
    const lists = places.filter((p) => !p.suspended_at).slice(0, 10).map((p) => pages(`/user/installations/${p.id}/repositories`, 3, (data) => data.repositories));
    return (await Promise.all(lists)).flat();
  }
  const commentAt = (t) => `/repos/${t.repo}/issues/comments/${t.comment}`;
  async function ownComment(t) {
    const [comment, login] = await Promise.all([call('GET', commentAt(t)), me()]);
    if (comment.user?.login !== login || !comment.issue_url.endsWith(`/${t.number}`)) throw new Refused('Only your own comments can be changed.', 403);
    return comment;
  }

  const writes = {
    async close(t) {
      if (t.reason !== 'duplicate') return void (await call('PATCH', at(t), { state: 'closed', state_reason: t.reason }));
      const [issue, of] = await Promise.all([call('GET', at(t)), call('GET', at({ ...t, number: t.of })).catch((e) => { throw e.status === 404 ? new Refused(`There is no #${t.of} in this repo.`, 404) : e; })]);
      await graph('mutation($id: ID!, $of: ID!) { closeIssue(input: { issueId: $id, stateReason: DUPLICATE, duplicateIssueId: $of }) { issue { id } } }', { id: issue.node_id, of: of.node_id });
    },
    async reopen(t) {
      await call('PATCH', at(t), { state: 'open' });
    },
    async comment(t) {
      await call('POST', `${at(t)}/comments`, { body: t.body });
    },
    async editComment(t) {
      await ownComment(t);
      await call('PATCH', commentAt(t), { body: t.body });
    },
    async deleteComment(t) {
      await ownComment(t);
      await call('DELETE', commentAt(t));
    },
    async title(t) {
      await call('PATCH', at(t), { title: t.title });
    },
    async body(t) {
      const now = (await call('GET', at(t))).body ?? '';
      if (markOf(now) !== t.mark) throw new Refused('The text was changed on GitHub meanwhile. Copy yours, then edit it again.', 409);
      await call('PATCH', at(t), { body: t.body });
    },
    async labels(t) {
      if (t.add.length) await call('POST', `${at(t)}/labels`, { labels: t.add });
      for (const name of t.remove) await call('DELETE', `${at(t)}/labels/${encodeURIComponent(name)}`).catch((e) => { if (e.status !== 404) throw e; });
    },
    async people(t) {
      if (t.add.length) await call('POST', `${at(t)}/assignees`, { assignees: t.add });
      if (t.remove.length) await call('DELETE', `${at(t)}/assignees`, { assignees: t.remove });
    },
    async create(t) {
      const { number } = await call('POST', `/repos/${t.repo}/issues`, { title: t.title, body: t.body, labels: t.labels, assignees: t.people });
      return { number };
    },
    async rerun(t) {
      await call('POST', `/repos/${t.repo}/actions/runs/${t.run}/rerun-failed-jobs`);
    },
    async renameLabel(t) {
      await call('PATCH', `/repos/${t.repo}/labels/${encodeURIComponent(t.from)}`, { new_name: t.to }).catch((e) => { throw e.status === 422 ? new Refused(`GitHub refused the name "${t.to}". Another label may have it already.`, 422) : e; });
    },
  };

  const asks = {
    async me() {
      const { login, avatar_url: url } = await readMe();
      return { me: login, picture: /^https:\/\/avatars\.githubusercontent\.com\/([\w/]+)/.exec(url)?.[1] ?? '' };
    },
    async repos() {
      const all = isApp ? await givenRepos() : await pages('/user/repos?sort=pushed', 5);
      return all.filter((r) => !r.archived && r.has_issues && (r.permissions?.push || r.permissions?.triage)).map((r) => ({ id: r.node_id, name: r.full_name, isPrivate: r.private }));
    },
    async options({ repo }) {
      const [labels, people] = await Promise.all([pages(`/repos/${repo}/labels`, 3), pages(`/repos/${repo}/assignees`, 3)]);
      return { labels: labels.map((l) => ({ name: l.name, color: l.color })), people: people.map((p) => p.login) };
    },
    async runs({ repo }) {
      const { workflow_runs: runs } = await call('GET', `/repos/${repo}/actions/runs?per_page=20`);
      return runs.map((r) => ({ id: r.id, name: r.name ?? '', title: r.display_title, state: r.status === 'completed' ? r.conclusion : r.status, branch: r.head_branch ?? '', at: r.run_started_at ?? r.created_at, url: r.html_url }));
    },
    comment: async (t) => ({ body: (await ownComment(t)).body ?? '' }),
    body: async (t) => ({ body: (await call('GET', at(t))).body ?? '' }),
    preview: async ({ repo, text }) => ({ html: await call('POST', '/markdown', { text, mode: 'gfm', context: repo }, 'text') }),
    async refs({ repo, words }) {
      // Signs could turn the search to another repo.
      const clean = words.replace(/[^\p{L}\p{N}_-]+/gu, ' ').replace(/(^|\s)-+/g, '$1').trim();
      if (!clean) {
        const list = await call('GET', `/repos/${repo}/issues?state=all&sort=updated&per_page=100`);
        return list.map((i) => ({ number: i.number, title: i.title, state: i.pull_request?.merged_at ? 'MERGED' : i.state.toUpperCase(), isPull: !!i.pull_request }));
      }
      const fields = 'number title state repository { nameWithOwner }';
      const found = await graph(`query($q: String!) { search(type: ISSUE, query: $q, first: 20) { nodes { __typename ... on Issue { ${fields} } ... on PullRequest { ${fields} } } } }`, { q: `repo:${repo} in:title ${clean}` });
      return found.search.nodes.filter((n) => n?.repository?.nameWithOwner.toLowerCase() === repo.toLowerCase()).map((n) => ({ number: n.number, title: n.title, state: n.state, isPull: n.__typename === 'PullRequest' }));
    },
    async templates({ repo }) {
      const [owner, name] = repo.split('/');
      const own = templatesIn((await graph(TEMPLATES, { owner, name })).repository);
      if (own.length || name === '.github') return own;
      // Without its own, a repo uses the public ones of its owner.
      const shared = await graph(TEMPLATES, { owner, name: '.github' }).catch(() => null);
      return shared?.repository?.isPrivate === false ? templatesIn(shared.repository) : [];
    },
  };
  return { write: (task) => writes[task.do](task), ask: (question) => asks[question.what](question) };
}

// The places where GitHub looks for templates of issues.
const FOLDERS = ['.github', '', 'docs'].map((f) => (f ? `${f}/` : f));
const FILES = '... on Blob { text }';
const TEMPLATES = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { isPrivate ${FOLDERS.map((f, i) => `d${i}: object(expression: "HEAD:${f}ISSUE_TEMPLATE") { ... on Tree { entries { name object { ${FILES} } } } } f${i}: object(expression: "HEAD:${f}ISSUE_TEMPLATE.md") { ${FILES} }`).join(' ')} } }`;
function templatesIn(found) {
  const files = FOLDERS.flatMap((_, i) => [
    ...(found?.[`d${i}`]?.entries ?? []).map((e) => ({ name: e.name, text: e.object?.text })),
    { name: 'ISSUE_TEMPLATE.md', text: found?.[`f${i}`]?.text },
  ]);
  return files.filter((f) => /\.(md|ya?ml)$/i.test(f.name) && !/^config\./i.test(f.name) && f.text && f.text.length <= LONGEST_TEXT).slice(0, 30);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Does the tasks of a job one after the other, and goes on where it stopped. `save` runs before a task that must not
// happen twice and after every task. When one fails, later ones on the same issue are left out. It stops early when `goesOn` says so.
export async function work(job, write, save, goesOn = () => true) {
  const same = (a, b) => a.number && a.repo === b.repo && a.number === b.number;
  while (job.results.length < job.tasks.length && goesOn()) {
    const at = job.results.length;
    const task = job.tasks[at];
    let result;
    if (job.tasks.slice(0, at).some((t, i) => same(t, task) && job.results[i].error)) result = { error: 'Left out, because the step before it failed.' };
    else if (ONCE.includes(task.do) && job.begun === at) result = { error: 'This was interrupted, so it may have happened or not. Look before you try again.' };
    else {
      if (ONCE.includes(task.do)) {
        job.begun = at;
        await save();
      }
      for (let tries = 1; !result; tries++) {
        try {
          result = (await write(task)) ?? {};
        } catch (e) {
          if (e.wait && e.wait <= LONGEST_WAIT && tries < 4) await sleep(e.wait);
          else result = { error: e.message };
        }
      }
    }
    job.results.push(result);
    await save();
  }
}
