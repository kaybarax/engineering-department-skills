#!/usr/bin/env node
// One Cypress run on a local app: start the app, wait for /health/ready, run Cypress, join the JUnit files, stop the app.
//   cypress-run.mjs [--server-timeout SECONDS (300)] [--run-timeout SECONDS (1800)] [cypress run arguments...]
// Reads: PORT (3000), E2E_SERVER_COMMAND (node --run start), E2E_TEST_USER_EMAIL and E2E_TEST_USER_PASSWORD (generated when unset),
// CYPRESS_BASE_URL (then no app is started; on any host but loopback only *.smoke.cy.ts specs run).
// Writes reports/e2e-cypress.xml and reports/e2e-cypress-server.log. Run it in the package that has cypress.config.ts.
// Exit: the code of Cypress; 1 when the app or the report is missing; 2 for refused arguments; 128+n after a signal.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { mergeJunit } from './merge-junit.mjs';

const REPORTS = 'reports/cypress';
const MERGED = 'reports/e2e-cypress.xml';
const LOG = 'reports/e2e-cypress-server.log';
const SMOKE = 'cypress/e2e/**/*.smoke.cy.ts';

class Refused extends Error {}
const running = new Set();
let interrupted = null;

function options(argv) {
  const seconds = { '--server-timeout': 300, '--run-timeout': 1800 };
  const rest = [...argv];
  while (rest.length > 0 && rest[0] in seconds) {
    const name = rest.shift();
    const value = Number(rest.shift());
    if (!(value > 0)) throw new Refused(`${name} needs a number of seconds`);
    seconds[name] = value;
  }
  const bad = rest.find((a) => /^(--record|--key|-k|--parallel|--ci-build-id|--pass-with-no-tests)(=|$)/.test(a));
  if (bad) throw new Refused(`${bad.split('=')[0]} is not allowed here: no Cypress Cloud, and a run without tests is a failure`);
  return { serverTimeout: seconds['--server-timeout'], runTimeout: seconds['--run-timeout'], rest };
}

const valueOf = (args, ...names) => {
  for (const [i, a] of args.entries()) {
    const name = names.find((n) => a === n || a.startsWith(`${n}=`));
    if (name) return a === name ? (args[i + 1] ?? '') : a.slice(name.length + 1);
  }
  return undefined;
};

function cypressArguments(rest, external) {
  const args = ['run', ...(valueOf(rest, '--browser', '-b') === undefined ? ['--browser', 'chrome'] : []), '--posix-exit-codes', ...rest];
  if (!external) return args;
  // Only read-only specs may touch an environment that others use.
  const spec = valueOf(rest, '--spec', '-s');
  if (spec === undefined) return [...args, '--spec', SMOKE];
  if (!spec.split(',').every((s) => s.trim().endsWith('.smoke.cy.ts'))) throw new Refused(`only *.smoke.cy.ts specs run against ${external}`);
  return args;
}

/** Starts a process in a group of its own, so that everything it starts can be stopped with it. */
function launch(command, args, spawnOptions) {
  const child = spawn(command, args, { ...spawnOptions, detached: true });
  const job = { child, ended: null };
  running.add(job);
  job.exit = new Promise((resolve) => {
    child.once('error', (error) => resolve({ code: 1, error }));
    child.once('exit', (code, signal) => resolve({ code: code ?? 1, signal }));
  }).then((result) => { job.ended = result; return result; });
  return job;
}
const signal = (job, name) => {
  if (!job.child.pid) return false;
  try { return process.kill(-job.child.pid, name); } catch { return false; } // nothing left in the group
};
async function stop(job) {
  running.delete(job);
  signal(job, 'SIGTERM');
  for (let i = 0; i < 50 && signal(job, 0); i += 1) await sleep(100);
  signal(job, 'SIGKILL');
}

const listening = (port) => new Promise((resolve) => {
  const socket = connect({ port, host: '127.0.0.1' }, () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

async function startApp(port, timeout, env) {
  if (await listening(port)) {
    throw new Error(`port ${port} is already in use. Stop that app, set PORT, or test it as it is with CYPRESS_BASE_URL=http://127.0.0.1:${port}`);
  }
  const start = env.E2E_SERVER_COMMAND || 'node --run start';
  // Started by the sign-in helper: it seeds the test identity provider and passes AUTH_* to the app.
  const command = existsSync('e2e/oidc.sh') ? `bash e2e/oidc.sh run -- ${start}` : start;
  const log = openSync(LOG, 'w');
  const app = launch('bash', ['-c', command], { stdio: ['ignore', log, log], env: { ...env, PORT: String(port), APP_ENV: 'test' } });
  const ready = `http://127.0.0.1:${port}/health/ready`;
  const until = Date.now() + timeout * 1000;
  let status = 'no answer';
  const failed = (why) => new Error(`${why}\n--- end of ${LOG}\n${readFileSync(LOG, 'utf8').split('\n').slice(-30).join('\n')}`);
  while (Date.now() < until && !interrupted) {
    if (app.ended) throw failed(`the app exited with ${app.ended.code} before it was ready: ${command}`);
    try {
      ({ status } = await fetch(ready, { redirect: 'manual', signal: AbortSignal.timeout(2000) }));
      if (status === 200) return app;
    } catch { /* not listening yet */ }
    await sleep(250);
  }
  throw failed(`not ready after ${timeout} s: ${ready} answered ${status}`);
}

async function main() {
  const { serverTimeout, runTimeout, rest } = options(process.argv.slice(2));
  const env = { ...process.env, CYPRESS_CRASH_REPORTS: '0', CYPRESS_COMMERCIAL_RECOMMENDATIONS: '0' };
  delete env.CYPRESS_RECORD_KEY; // results stay in the project
  delete env.ELECTRON_RUN_AS_NODE; // set in the terminals of some editors; Cypress does not start with it
  const base = env.CYPRESS_BASE_URL;
  const local = !base || ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname);
  const args = cypressArguments(rest, local ? null : base);

  if (!base && existsSync('e2e/oidc.sh') && !(env.E2E_TEST_USER_EMAIL && env.E2E_TEST_USER_PASSWORD)) {
    // A throwaway user for this run only, so CI needs no secret.
    env.E2E_TEST_USER_EMAIL = `e2e-${randomUUID()}@example.test`;
    env.E2E_TEST_USER_PASSWORD = randomUUID();
  }
  rmSync(REPORTS, { recursive: true, force: true });
  rmSync(MERGED, { force: true });
  mkdirSync('reports', { recursive: true });

  const port = Number(env.PORT || 3000);
  const app = base ? null : await startApp(port, serverTimeout, env);
  const cypress = launch('cypress', args, {
    stdio: 'inherit',
    env: { ...env, PORT: String(port), PATH: `${path.resolve('node_modules/.bin')}${path.delimiter}${env.PATH}` },
  });
  const timer = new AbortController();
  const first = await Promise.race([
    cypress.exit.then((r) => (r.error ? { problem: `cannot start cypress: ${r.error.message}` } : { code: r.code })),
    ...(app ? [app.exit.then(() => ({ problem: `the app exited during the run; see ${LOG}` }))] : []),
    sleep(runTimeout * 1000, { problem: `run timeout: Cypress did not finish within ${runTimeout} s` }, { signal: timer.signal }).catch(() => new Promise(() => {})),
  ]);
  timer.abort();
  if (first.problem) throw new Error(first.problem);
  let code = first.code;
  try {
    const { reports, tests, failures, skipped } = mergeJunit(REPORTS, MERGED);
    console.log(`${MERGED}: ${reports} spec(s), ${tests} test(s), ${failures} failed, ${skipped} skipped`);
  } catch (error) {
    console.error(`FAIL: ${error.message}`);
    code ||= 1;
  }
  return code;
}

const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
const cleanUp = () => Promise.all([...running].map(stop));
for (const [name, code] of Object.entries(SIGNALS)) {
  process.once(name, async () => {
    interrupted = name;
    await cleanUp();
    process.exit(code);
  });
}
let exitCode;
try {
  exitCode = await main();
} catch (error) {
  exitCode = error instanceof Refused ? 2 : 1;
  if (!interrupted) console.error(`FAIL: ${error.message}`);
}
if (!interrupted) {
  await cleanUp();
  process.exit(exitCode);
}
