import { chromium } from '@playwright/test';
const repos = ['cli/cli', 'vitejs/vite', 'vercel/next.js', 'microsoft/vscode', 'oven-sh/bun', 'tailwindlabs/tailwindcss', 'withastro/astro', 'facebook/react', 'home-assistant/core', 'jiaweing/issue-dashboard'];
const kinds = {
  table: /^\s*\|?[ :|-]*-{3,}[ :|-]*\|[ :|-]*$/m, alert: /^> \[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/m, details: /<details/i, comment: /<!--/,
  tasks: /^\s*[-*] \[[ xX]\] /m, crlf: /\r\n/, picture: /!\[|<img/, code: /^```/m,
};
const all = [];
for (const repo of repos) {
  const r = await fetch(`https://api.github.com/repos/${repo}/issues?state=all&per_page=100`, { headers: { authorization: `Bearer ${process.env.GH_TOKEN}` } });
  if (!r.ok) { console.log('skip', repo, r.status); continue; }
  for (const i of await r.json()) if (i.body && i.body.length < 20000) all.push({ id: `${repo}#${i.number}`, body: i.body, has: Object.keys(kinds).filter((k) => kinds[k].test(i.body)) });
}
const need = Object.fromEntries(Object.keys(kinds).map((k) => [k, 3]));
const ten = [];
while (ten.length < 10) {
  const worth = (i) => i.has.reduce((n, k) => n + (need[k] > 0 ? 10 : 1), 0) - ten.filter((t) => t.id.split('#')[0] === i.id.split('#')[0]).length * 5;
  const next = all.filter((i) => !ten.includes(i)).sort((a, b) => worth(b) - worth(a))[0];
  ten.push(next);
  for (const k of next.has) need[k]--;
}
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGE rror', e.message.slice(0, 200)));
await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
await page.goto('http://probe.test/');
await page.addScriptTag({ path: 'probe/out.js', type: 'module' });
await page.waitForFunction(() => window.probe);
const count = {};
for (const i of ten) {
  const row = await page.evaluate((body) => {
    const same = {};
    for (const [name, go] of Object.entries(window.probe)) {
      try {
        const out = go(body);
        const flat = (t) => t.replace(/\r\n?/g, '\n').trim();
        same[name] = out === body ? 'same' : flat(out) === flat(body) ? 'ends only' : 'changed';
      } catch (e) { same[name] = 'error ' + String(e.message).slice(0, 60); }
    }
    return same;
  }, i.body);
  console.log('ROW', i.id, i.has.join('+'), JSON.stringify(row));
  for (const [k, v] of Object.entries(row)) ((count[k] ??= {})[v.split(' ')[0]] = (count[k][v.split(' ')[0]] ?? 0) + 1);
}
console.log('SUM', JSON.stringify(count));
await browser.close();
