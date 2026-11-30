// Runs one child in its own process group, and stops only that group.
import { spawn } from 'node:child_process';

let active = null;
const killGroup = (child, signal) => { try { process.kill(-child.pid, signal); } catch { /* already gone */ } };
export function stopActive() { if (active) killGroup(active, 'SIGKILL'); }

export function runProcess({ file, args, cwd, env, timeoutMs, maxBytes = 20e6, graceMs = 3000 }) {
  return new Promise((done) => {
    const started = Date.now();
    const out = { stdout: [], stderr: [] };
    const size = { stdout: 0, stderr: 0 };
    let timedOut = false, overflow = false, settled = false;
    const child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    active = child;
    let hard;
    const stop = () => { killGroup(child, 'SIGTERM'); hard ??= setTimeout(() => killGroup(child, 'SIGKILL'), graceMs); };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    for (const k of ['stdout', 'stderr']) child[k].on('data', (b) => {
      size[k] += b.length;
      if (size[k] > maxBytes) { if (!overflow) { overflow = true; stop(); } } else out[k].push(b);
    });
    const finish = (extra) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer); clearTimeout(hard);
      killGroup(child, 'SIGKILL'); // helpers that outlived the session
      if (active === child) active = null;
      done({ timedOut, overflow, ms: Date.now() - started, stdout: Buffer.concat(out.stdout).toString('utf8'), stderr: Buffer.concat(out.stderr).toString('utf8'), ...extra });
    };
    child.on('error', (e) => finish({ code: null, signal: null, spawnError: e.message }));
    // "exit", not "close": a grandchild may keep the pipes open for ever.
    child.on('exit', (code, signal) => { const t = setTimeout(() => finish({ code, signal }), 500); child.on('close', () => { clearTimeout(t); finish({ code, signal }); }); });
  });
}
