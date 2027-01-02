// Every issue of every repo in a few numbers each, for the stats page.
// The first run reads all of them. After that only what changed.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * 24 * HOUR_MS;
// Goes up when more is kept of an issue, so that every repo is read again.
const FORM = 2;
// Closed issues keep their title and people for as long as they can be from today.
const RECENT_MS = 48 * HOUR_MS;
const minutes = (iso) => Math.floor(Date.parse(iso) / 60_000);

const PAGE = `query($id: ID!, $after: String, $since: DateTime) { node(id: $id) { ... on Repository {
  issues(first: 100, after: $after, filterBy: { since: $since }, orderBy: { field: UPDATED_AT, direction: ASC }) {
    pageInfo { hasNextPage endCursor }
    nodes { number title state stateReason createdAt closedAt updatedAt comments { totalCount } author { login } assignees(first: 10) { nodes { login } } labels(first: 15) { nodes { name } }
      issueType { name } issueFieldValues(first: 5) { nodes { ... on IssueFieldSingleSelectValue { name field { ... on IssueFieldSingleSelect { name } } } } } } } } } }`;

// Type, priority and effort are labels in some repos and fields in others. Here they all become labels, such as `priority:high`.
function labelsOf(n) {
  const labels = [...new Set(n.labels.nodes.map((l) => l.name.toLowerCase().replace(/:\s+/, ':')))];
  const add = (kind, value) => { if (value && !labels.some((l) => l.startsWith(`${kind}:`))) labels.push(`${kind}:${value.toLowerCase()}`); };
  const field = (name) => n.issueFieldValues?.nodes.find((f) => f?.field?.name === name)?.name;
  add('type', n.issueType?.name);
  add('priority', field('Priority')?.replace('Urgent', 'Critical'));
  add('effort', field('Effort'));
  return labels;
}

export async function openHistory({ gql, file, log }) {
  const kept = await readFile(file, 'utf8').then(JSON.parse, () => ({})); // repo id -> { name, isPrivate, last, read, issues }
  let busy = false;
  let texts = null; // { all, open, v: { all, open } }

  async function read(repo, whole) {
    const before = kept[repo.id];
    const issues = whole ? {} : { ...before.issues };
    let last = whole ? null : before.last;
    let after = null;
    const since = last;
    do {
      const { node } = await gql(PAGE, { id: repo.id, after, since });
      const page = node?.issues;
      if (!page) return;
      for (const n of page.nodes) {
        if (!n) continue;
        issues[n.number] = {
          created: n.createdAt, closed: n.state === 'CLOSED' ? n.closedAt : null, updated: n.updatedAt, dropped: n.stateReason === 'NOT_PLANNED',
          comments: n.comments.totalCount, labels: labelsOf(n), title: n.title,
          by: n.author?.login ?? 'ghost', people: n.assignees.nodes.map((p) => p.login),
        };
        if (!last || n.updatedAt > last) last = n.updatedAt;
      }
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    kept[repo.id] = { ...before, name: repo.name, isPrivate: repo.isPrivate, last, issues, form: whole ? FORM : before.form, read: whole ? Date.now() : before.read };
  }

  // A moved or deleted issue leaves no trace but the count, so a wrong count reads the repo again.
  function need(repo) {
    const have = kept[repo.id];
    if (!have || have.form !== FORM || Date.now() - have.read > WEEK_MS) return 'all';
    if (repo.last && (!have.last || repo.last > have.last)) return 'new';
    const all = Object.values(have.issues);
    const wrong = all.length !== repo.total || all.filter((i) => !i.closed).length !== repo.open;
    return wrong && Date.now() - have.read > HOUR_MS ? 'all' : null;
  }

  function write() {
    const make = (repos) => {
      const [labels, people] = [new Map(), new Map()];
      const placeIn = (all) => (name) => all.get(name) ?? (all.set(name, all.size), all.size - 1);
      const [at, who] = [placeIn(labels), placeIn(people)];
      // Who opened it, and who it is assigned to.
      const peopleOf = (i) => (i.by ? [who(i.by), i.people.map(who)] : []);
      const isRecent = (i) => Date.now() - Date.parse(i.closed) < RECENT_MS;
      const rows = repos.map((r) => ({
        name: r.name, isPrivate: r.isPrivate,
        // Open: number, created, labels, updated, comments, title, people.
        // Closed: number, created, labels, closed, 1 when not planned, and for the recent ones title, people.
        open: Object.entries(r.issues).filter(([, i]) => !i.closed).map(([n, i]) => [Number(n), minutes(i.created), i.labels.map(at), minutes(i.updated), i.comments, i.title, ...peopleOf(i)]),
        closed: Object.entries(r.issues).filter(([, i]) => i.closed).map(([n, i]) => [Number(n), minutes(i.created), i.labels.map(at), minutes(i.closed), ...(isRecent(i) ? [i.dropped ? 1 : 0, i.title, ...peopleOf(i)] : i.dropped ? [1] : [])]),
      }));
      return JSON.stringify({ labels: [...labels.keys()], people: [...people.keys()], repos: rows });
    };
    const repos = Object.values(kept).sort((a, b) => a.name.localeCompare(b.name));
    const all = make(repos);
    const open = make(repos.filter((r) => r.isPrivate === false));
    const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
    texts = { all, open, v: { all: hash(all), open: hash(open) } };
  }
  const whole = () => Object.keys(kept).length > 0 && Object.values(kept).every((r) => r.read);
  if (whole()) write();

  // `repos`: { id, name, isPrivate, open, total, last }. With `only`, all other repos are gone.
  async function update(repos, only = false) {
    if (busy) return;
    busy = true;
    try {
      let changed = false;
      if (only) {
        const ids = new Set(repos.map((r) => r.id));
        for (const id of Object.keys(kept)) if (!ids.has(id)) { delete kept[id]; changed = true; }
      }
      // A repo that just became private must leave the public numbers at once.
      for (const r of repos) {
        const have = kept[r.id];
        if (have && (have.isPrivate !== r.isPrivate || have.name !== r.name)) { Object.assign(have, { isPrivate: r.isPrivate, name: r.name }); changed = true; }
      }
      if (changed) write();
      const queue = repos.map((r) => [r, need(r)]).filter(([, what]) => what);
      const next = async () => {
        for (let job = queue.shift(); job; job = queue.shift()) {
          await read(job[0], job[1] === 'all').then(() => { changed = true; }, (e) => log('history:', job[0].name, e.message));
        }
      };
      await Promise.all([next(), next(), next()]);
      if (!changed) return;
      write();
      await writeFile(file, JSON.stringify(kept));
    } finally {
      busy = false;
    }
  }

  return { update, get texts() { return texts; } };
}
