// Keeps server.mjs running: starts it again when it stops, and writes what it says to server.log.
import { spawn } from 'node:child_process';
import { closeSync, openSync, statSync, writeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const file = fileURLToPath(new URL('server.log', import.meta.url));
const MAX_LOG = 1_000_000;
let wait = 2_000;

function start() {
  const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
  const log = openSync(file, size > MAX_LOG ? 'w' : 'a');
  const since = Date.now();
  const child = spawn(process.execPath, ['server.mjs'], { cwd: here, stdio: ['ignore', log, log], windowsHide: true });
  child.on('exit', (code, signal) => {
    // 0 means that another one is already running.
    if (code === 0) return closeSync(log);
    wait = Date.now() - since > 60_000 ? 2_000 : Math.min(wait * 2, 60_000);
    writeSync(log, `${new Date().toISOString()} stopped (${signal ?? code}), starts again in ${wait / 1000} s\n`);
    closeSync(log);
    setTimeout(start, wait);
  });
}
start();
