// Changes on GitHub for the page on localhost, with the login of this PC. server.mjs loads this only without SITE:
// a site has visitors, and they change issues with their own login, see worker/login.js.
import { readFile, rename, writeFile } from 'node:fs/promises';
import { check, gitHub, work } from './actions.mjs';

const MINE_MS = 5 * 60_000;
const ANSWER_MS = 2_000;
const JOB_MS = 2 * 86_400_000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// `send` asks GitHub. `changed` runs after each change, `follow` after the last one of a job.
export async function openLocal({ send, file, accounts, log, changed, follow }) {
  const github = gitHub(send);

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
    await changed(task, repo);
    return result;
  }

  // Jobs are on disk before they start. They go on without the page and after a restart, and the same job never runs twice.
  // A finished one keeps only its results, for a page that asks again.
  const jobs = new Map(await readFile(file, 'utf8').then((text) => JSON.parse(text).map((j) => [j.id, j]), () => []));
  const ending = new Map(); // job id -> promise of its end
  let line = Promise.resolve();
  let saving = Promise.resolve();
  const saveJobs = () => (saving = saving.then(async () => {
    await writeFile(`${file}.new`, JSON.stringify([...jobs.values()]));
    await rename(`${file}.new`, file);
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

  return {
    act,
    // What a restart interrupted.
    goOn() {
      for (const job of jobs.values()) if (!job.done) queue(job);
    },
  };
}
