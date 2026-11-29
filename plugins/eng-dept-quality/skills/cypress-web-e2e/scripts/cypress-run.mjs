#!/usr/bin/env node
// One Cypress run on a local app: start the app, wait for /health/ready, run Cypress, join the JUnit files, stop the app.
//   cypress-run.mjs [--server-timeout SECONDS (300)] [--run-timeout SECONDS (1800)] [--spec LIST] [--browser NAME]
//                   [--headed|--headless] [--quiet] [--e2e] [--runner-ui|--no-runner-ui]
// Only these options are accepted, and only a few CYPRESS_* variables reach Cypress: everything else (retries, base URL,
// reporter, config file, Cypress Cloud) is decided by the committed cypress.config.*.
// Reads: PORT (3000), E2E_SERVER_COMMAND (node --run start), E2E_READY_PATH (/health/ready),
// E2E_TEST_USER_EMAIL and E2E_TEST_USER_PASSWORD (generated when unset), AUTH_REDIRECT_URI (auth on another origin),
// E2E_BASE_URL or CYPRESS_BASE_URL (then no app is started; on any host but loopback only *.smoke.cy.* specs run).
// Writes reports/e2e-cypress.xml and reports/e2e-cypress-server.log. Run it in the package that has cypress.config.ts.
// Exit: the code of Cypress; 1 when the app or the report is missing or a test failed; 2 for refused arguments; 128+n after a signal.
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
const SMOKE = ['ts', 'tsx', 'js', 'jsx'].map((e) => `**/*.smoke.cy.${e}`).join(',');
// One literal path or pattern of one smoke spec: no braces, brackets, pipes or commas that could also select another file.
const SMOKE_SPEC = /^[\w./*@ -]+\.smoke\.cy\.[jt]sx?$/;
const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'];
// Cypress reads every other variable with this prefix, in any case, as configuration that overrides cypress.config.*.
const CYPRESS_VARIABLE = /^(npm_(package_)?config_)?cypress_/i;
const ALLOWED_VARIABLE = /^(CYPRESS_|npm_config_cypress_)(CACHE_FOLDER|RUN_BINARY|VERIFY_TIMEOUT|SKIP_VERIFY)$/i;
const VALUE_OPTIONS = { '--spec': '--spec', '-s': '--spec', '--browser': '--browser', '-b': '--browser' };
const FLAGS = new Set(['--headed', '--headless', '--quiet', '-q', '--e2e', '--runner-ui', '--no-runner-ui']);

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
  const given = {};
  const flags = [];
  while (rest.length > 0) {
    const argument = rest.shift();
    if (FLAGS.has(argument)) { flags.push(argument); continue; }
    const [, long, attached] = /^(--[^=]+)=([\s\S]*)$/.exec(argument) ?? [];
    const name = VALUE_OPTIONS[long ?? argument];
    if (!name) throw new Refused(`${/^-{0,2}[\w-]*/.exec(argument)[0] || 'an argument'} is not accepted. Accepted: ${[...Object.keys(VALUE_OPTIONS), ...FLAGS].join(' ')}. Settings belong in the Cypress config file; Cypress Cloud is not used`);
    if (given[name] !== undefined) throw new Refused(`${name} is given twice`);
    const value = attached ?? rest.shift();
    if (!value || value.startsWith('-')) throw new Refused(`${name} needs a value`);
    given[name] = value;
  }
  return { serverTimeout: seconds['--server-timeout'], runTimeout: seconds['--run-timeout'], flags, spec: given['--spec'], browser: given['--browser'] };
}

/** The running app to test, or null. `external` is its host when that is not this machine. Never prints a URL: it can hold a password. */
function target(env) {
  const parse = (name) => {
    if (!env[name]) return null;
    const url = URL.canParse(env[name]) ? new URL(env[name]) : null;
    if (!url || !['http:', 'https:'].includes(url.protocol)) throw new Refused(`${name} is not an http or https address`);
    return url;
  };
  const [neutral, own, callback] = ['E2E_BASE_URL', 'CYPRESS_BASE_URL', 'AUTH_REDIRECT_URI'].map(parse);
  if (neutral && own && neutral.href !== own.href) throw new Refused('E2E_BASE_URL and CYPRESS_BASE_URL differ');
  const base = neutral ?? own;
  const external = [base, callback].find((url) => url && !LOOPBACK.includes(url.hostname))?.host ?? null;
  return { base: base && base.href.replace(/\/$/, ''), external };
}

function cypressArguments({ flags, spec, browser }, external, posix) {
  if (external && spec !== undefined && !spec.split(',').every((s) => SMOKE_SPEC.test(s.trim()))) {
    throw new Refused(`only *.smoke.cy.* specs, named without braces, run against ${external}`);
  }
  const specs = spec ?? (external ? SMOKE : undefined);
  return ['run', '--browser', browser ?? 'chrome', ...(posix ? ['--posix-exit-codes'] : []), ...flags, ...(specs === undefined ? [] : ['--spec', specs])];
}

/** What Cypress may see: not one variable that changes its configuration. */
function cypressEnvironment(env) {
  const dropped = Object.keys(env).filter((k) => CYPRESS_VARIABLE.test(k) && !ALLOWED_VARIABLE.test(k));
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !dropped.includes(k)));
  delete clean.ELECTRON_RUN_AS_NODE; // set in the terminals of some editors; Cypress does not start with it
  const named = dropped.filter((k) => !['CYPRESS_BASE_URL', 'CYPRESS_CRASH_REPORTS', 'CYPRESS_COMMERCIAL_RECOMMENDATIONS'].includes(k));
  if (named.length > 0) console.error(`not passed to Cypress: ${named.join(', ')}. Settings belong in the Cypress config file`);
  return { ...clean, CYPRESS_CRASH_REPORTS: '0', CYPRESS_COMMERCIAL_RECOMMENDATIONS: '0', PATH: `${path.resolve('node_modules/.bin')}${path.delimiter}${env.PATH}` };
}

/** Starts a process in a group of its own, so that everything it starts can be stopped with it. */
function launch(command, args, spawnOptions) {
  if (interrupted) throw new Error(`stopped by ${interrupted}`);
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
function stop(job) {
  job.stopped ??= (async () => {
    signal(job, 'SIGTERM');
    for (let i = 0; i < 50 && signal(job, 0); i += 1) await sleep(100);
    signal(job, 'SIGKILL');
  })();
  return job.stopped;
}

/** Older versions (13, for example) refuse --posix-exit-codes; there the exit code is the number of failed tests. */
async function knowsPosixExitCodes(env) {
  const help = launch('cypress', ['run', '--help'], { stdio: ['ignore', 'pipe', 'inherit'], env });
  let text = '';
  help.child.stdout?.on('data', (d) => { text += d; });
  const result = await Promise.race([help.exit, sleep(60_000, null, { ref: false })]);
  if (result) running.delete(help);
  if (!result || result.error || result.code !== 0) throw new Error(`cannot start cypress: ${result?.error?.message ?? `"cypress run --help" ${result ? `exited ${result.code}` : 'did not answer'}`}`);
  return text.includes('--posix-exit-codes');
}

/** A single-page app answers every unknown path with its HTML page: that is not a health endpoint. */
function readyPath(env) {
  const given = env.E2E_READY_PATH || '/health/ready';
  if (!/^\/(?![/\\])[\w./~%-]*$/.test(given)) throw new Refused('E2E_READY_PATH must be a path such as /health/ready');
  return { path: given, html: /(\/|\.html)$/.test(given) };
}

const listening = (port) => new Promise((resolve) => {
  const socket = connect({ port, host: '127.0.0.1' }, () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

async function startApp(port, timeout, env) {
  if (await listening(port)) {
    throw new Error(`port ${port} is already in use. Stop that app, set PORT, or test it as it is with E2E_BASE_URL=http://127.0.0.1:${port}`);
  }
  const start = env.E2E_SERVER_COMMAND || 'node --run start';
  // Started by the sign-in helper: it seeds the test identity provider and passes AUTH_* to the app.
  const command = existsSync('e2e/oidc.sh') ? `bash e2e/oidc.sh run -- ${start}` : start;
  const log = openSync(LOG, 'w');
  const app = launch('bash', ['-c', command], { stdio: ['ignore', log, log], env: { ...env, PORT: String(port), APP_ENV: 'test' } });
  const page = readyPath(env);
  const ready = `http://127.0.0.1:${port}${page.path}`;
  const until = Date.now() + timeout * 1000;
  let status = 'no answer';
  const failed = (why) => new Error(`${why}\n--- end of ${LOG}\n${readFileSync(LOG, 'utf8').split('\n').slice(-30).join('\n')}`);
  while (Date.now() < until && !interrupted) {
    if (app.ended) throw failed(`the app exited with ${app.ended.code} before it was ready: ${command}`);
    try {
      const answer = await fetch(ready, { redirect: 'manual', signal: AbortSignal.timeout(2000) });
      const html = !page.html && /html/i.test(answer.headers.get('content-type') ?? '');
      await answer.body?.cancel();
      status = html ? `${answer.status} with an HTML page` : answer.status;
      if (status === 200) return app;
    } catch { /* not listening yet */ }
    await sleep(250);
  }
  throw failed(`not ready after ${timeout} s: ${ready} answered ${status}. E2E_READY_PATH names another path`);
}

async function main() {
  const chosen = options(process.argv.slice(2));
  const env = { ...process.env };
  const { base, external } = target(env);
  cypressArguments(chosen, external, true); // refuse before anything is started or removed
  readyPath(env);
  const forCypress = cypressEnvironment(env);
  const posix = await knowsPosixExitCodes(forCypress);

  if (!base && existsSync('e2e/oidc.sh') && !(env.E2E_TEST_USER_EMAIL && env.E2E_TEST_USER_PASSWORD)) {
    // A throwaway user for this run only, so CI needs no secret.
    env.E2E_TEST_USER_EMAIL = `e2e-${randomUUID()}@example.test`;
    env.E2E_TEST_USER_PASSWORD = randomUUID();
  }
  rmSync(REPORTS, { recursive: true, force: true });
  rmSync(MERGED, { force: true });
  mkdirSync('reports', { recursive: true });

  const port = Number(env.PORT || 3000);
  const app = base ? null : await startApp(port, chosen.serverTimeout, env);
  const cypress = launch('cypress', cypressArguments(chosen, external, posix), {
    stdio: 'inherit',
    env: {
      ...forCypress,
      PORT: String(port),
      ...Object.fromEntries(['E2E_TEST_USER_EMAIL', 'E2E_TEST_USER_PASSWORD'].filter((k) => env[k]).map((k) => [k, env[k]])),
      CYPRESS_BASE_URL: base ?? `http://127.0.0.1:${port}`, // beats the config file, so the specs run where the guard looked
    },
  });
  const timer = new AbortController();
  const first = await Promise.race([
    cypress.exit.then((r) => (r.error ? { problem: `cannot start cypress: ${r.error.message}` } : { code: r.code })),
    ...(app ? [app.exit.then(() => ({ problem: `the app exited during the run; see ${LOG}` }))] : []),
    sleep(chosen.runTimeout * 1000, { problem: `run timeout: Cypress did not finish within ${chosen.runTimeout} s` }, { signal: timer.signal }).catch(() => new Promise(() => {})),
  ]);
  timer.abort();
  if (first.problem) throw new Error(first.problem);
  let code = posix ? first.code : Math.min(first.code, 1);
  try {
    const { reports, tests, failures, errors, skipped } = mergeJunit(REPORTS, MERGED);
    console.log(`${MERGED}: ${reports} spec(s), ${tests} test(s), ${failures + errors} failed, ${skipped} skipped`);
    if (failures + errors > 0) code ||= 1;
  } catch (error) {
    console.error(`FAIL: ${error.message}`);
    code ||= 1;
  }
  return code;
}

const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
// Runs once. A second signal while the app is still being stopped must not cut that short.
let ending = null;
const end = (code) => { ending ??= Promise.all([...running].map(stop)).then(() => process.exit(code)); return ending; };
for (const [name, code] of Object.entries(SIGNALS)) {
  process.on(name, () => {
    interrupted ??= name;
    end(code);
  });
}
let exitCode;
try {
  exitCode = await main();
} catch (error) {
  exitCode = error instanceof Refused ? 2 : 1;
  if (!interrupted) console.error(`FAIL: ${error.message}`);
}
await end(exitCode);
