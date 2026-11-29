// Self-contained: node --test scripts/cypress-run.test.mjs. A fake server and a fake `cypress` binary on PATH; no browser.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const script = path.join(import.meta.dirname, 'cypress-run.mjs');
const SERVER = `
const http = require('node:http');
require('node:fs').writeFileSync('server.json', JSON.stringify({ pid: process.pid, port: process.env.PORT, appEnv: process.env.APP_ENV, user: process.env.E2E_TEST_USER_EMAIL ?? null, pass: process.env.E2E_TEST_USER_PASSWORD ?? null }));
process.on('SIGTERM', () => { if (!process.argv.includes('--deaf')) process.exit(0); });
const at = Date.now();
http.createServer((q, s) => { s.statusCode = q.url === '/health/ready' && Date.now() - at > 300 && !process.argv.includes('--never') ? 200 : 503; s.end(); }).listen(Number(process.env.PORT), '127.0.0.1');
if (process.argv.includes('--dies')) setTimeout(() => process.exit(0), 1500);
`;
const CYPRESS = `#!/usr/bin/env node
const fs = require('node:fs');
fs.writeFileSync('cypress.json', JSON.stringify({ pid: process.pid, args: process.argv.slice(2), env: process.env }));
const r = process.env.FAKE_REPORT ?? 'pass';
if (r !== 'none') {
  fs.mkdirSync('reports/cypress', { recursive: true });
  fs.writeFileSync('reports/cypress/a.xml', '<testsuites tests="1"><testsuite name="s"><testcase name="t" classname="t"></testcase></testsuite></testsuites>');
}
if (process.env.FAKE_HANG) { process.on('SIGTERM', () => process.exit(143)); setInterval(() => {}, 1000); }
else process.exit(Number(process.env.FAKE_CODE ?? 0));
`;

const freePort = () => new Promise((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function gone(pid) {
  for (let i = 0; i < 50 && alive(pid); i += 1) await new Promise((r) => { setTimeout(r, 100); });
  return !alive(pid);
}

async function project(t, { signIn = false } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cypress-run-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'bin'));
  writeFileSync(path.join(dir, 'bin', 'cypress'), CYPRESS);
  chmodSync(path.join(dir, 'bin', 'cypress'), 0o755);
  writeFileSync(path.join(dir, 'server.cjs'), SERVER);
  if (signIn) {
    mkdirSync(path.join(dir, 'e2e'));
    writeFileSync(path.join(dir, 'e2e', 'oidc.sh'), 'set -e\n[[ "$1" == run && "$2" == -- ]]\necho yes >oidc.txt\nexec "${@:3}"\n');
  }
  return { dir, port: await freePort() };
}
function start({ dir, port }, args = [], env = {}) {
  const base = { ...process.env };
  for (const k of Object.keys(base)) if (/^(CYPRESS_|E2E_|FAKE_|PORT$|APP_ENV$)/.test(k)) delete base[k];
  const child = spawn(process.execPath, [script, ...args], {
    cwd: dir,
    env: { ...base, PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}`, PORT: String(port), E2E_SERVER_COMMAND: 'node server.cjs', ...env },
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  const done = new Promise((resolve) => { child.on('close', (code) => resolve({ code, output })); });
  return { child, done };
}
const json = (dir, name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
const unused = (dir) => !existsSync(path.join(dir, 'cypress.json'));

test('starts the app, waits until it is ready, runs Cypress, merges the report and stops the app', async (t) => {
  const p = await project(t);
  const r = await start(p).done;
  assert.equal(r.code, 0, r.output);
  const { args, env } = json(p.dir, 'cypress.json');
  assert.deepEqual(args.slice(0, 4), ['run', '--browser', 'chrome', '--posix-exit-codes']);
  assert.equal(env.CYPRESS_CRASH_REPORTS, '0');
  assert.equal(env.CYPRESS_COMMERCIAL_RECOMMENDATIONS, '0');
  const server = json(p.dir, 'server.json');
  assert.equal(server.appEnv, 'test');
  assert.equal(server.user, null, 'no sign-in helper, no user');
  assert.ok(await gone(server.pid), 'the app was stopped');
  assert.match(readFileSync(path.join(p.dir, 'reports/e2e-cypress.xml'), 'utf8'), /name="t"/);
});

test('with e2e/oidc.sh: one throwaway user, the same for app and tests, new in every run, never printed', async (t) => {
  const p = await project(t, { signIn: true });
  const seen = [];
  for (let i = 0; i < 2; i += 1) {
    const r = await start(p).done;
    assert.equal(r.code, 0, r.output);
    const server = json(p.dir, 'server.json');
    const { env, args } = json(p.dir, 'cypress.json');
    assert.ok(existsSync(path.join(p.dir, 'oidc.txt')));
    assert.match(server.user, /^e2e-.+@example\.test$/);
    assert.equal(env.E2E_TEST_USER_EMAIL, server.user);
    assert.equal(env.E2E_TEST_USER_PASSWORD, server.pass);
    assert.ok(!args.join(' ').includes(server.pass), 'not on a command line');
    assert.ok(!r.output.includes(server.pass));
    seen.push(server.pass);
  }
  assert.notEqual(seen[0], seen[1]);
});

test('a user that was set is kept', async (t) => {
  const p = await project(t, { signIn: true });
  await start(p, [], { E2E_TEST_USER_EMAIL: 'a@example.test', E2E_TEST_USER_PASSWORD: 'pw' }).done;
  assert.equal(json(p.dir, 'server.json').user, 'a@example.test');
});

test('passes on the exit code of Cypress, even with a good report', async (t) => {
  for (const code of [1, 2]) {
    const p = await project(t);
    const r = await start(p, [], { FAKE_CODE: String(code) }).done;
    assert.equal(r.code, code, r.output);
    assert.ok(await gone(json(p.dir, 'server.json').pid));
  }
});

test('a run without a report fails, and an old report is not reused', async (t) => {
  const p = await project(t);
  mkdirSync(path.join(p.dir, 'reports/cypress'), { recursive: true });
  for (const f of ['reports/cypress/old.xml', 'reports/e2e-cypress.xml']) writeFileSync(path.join(p.dir, f), '<testsuites><testsuite><testcase name="old"></testcase></testsuite></testsuites>');
  const r = await start(p, [], { FAKE_REPORT: 'none' }).done;
  assert.equal(r.code, 1, r.output);
  assert.equal(existsSync(path.join(p.dir, 'reports/e2e-cypress.xml')), false);
});

test('an app that never gets ready fails within the timeout and leaves no process', async (t) => {
  const p = await project(t);
  const began = Date.now();
  const r = await start(p, ['--server-timeout', '2'], { E2E_SERVER_COMMAND: 'node server.cjs --never' }).done;
  assert.equal(r.code, 1);
  assert.match(r.output, /not ready/);
  assert.ok(Date.now() - began < 15_000);
  assert.ok(unused(p.dir), 'Cypress was not started');
  assert.ok(await gone(json(p.dir, 'server.json').pid));
});

test('an app that exits while starting fails at once', async (t) => {
  const p = await project(t);
  const began = Date.now();
  const r = await start(p, ['--server-timeout', '60'], { E2E_SERVER_COMMAND: 'echo "no database" >&2; exit 3' }).done;
  assert.equal(r.code, 1);
  assert.match(r.output, /no database/, 'shows the end of the log');
  assert.ok(Date.now() - began < 15_000);
  assert.ok(unused(p.dir));
});

test('an app that dies during the run fails the run and stops Cypress', async (t) => {
  const p = await project(t);
  const r = await start(p, [], { E2E_SERVER_COMMAND: 'node server.cjs --dies', FAKE_HANG: '1' }).done;
  assert.equal(r.code, 1, r.output);
  assert.match(r.output, /exited during the run/);
  assert.ok(await gone(json(p.dir, 'cypress.json').pid));
});

test('a hanging Cypress is stopped at the run timeout', async (t) => {
  const p = await project(t);
  const r = await start(p, ['--run-timeout', '1'], { FAKE_HANG: '1' }).done;
  assert.equal(r.code, 1, r.output);
  assert.match(r.output, /run timeout/);
  assert.ok(await gone(json(p.dir, 'cypress.json').pid));
  assert.ok(await gone(json(p.dir, 'server.json').pid));
});

test('an app that ignores SIGTERM is killed', async (t) => {
  const p = await project(t);
  const r = await start(p, [], { E2E_SERVER_COMMAND: 'node server.cjs --deaf' }).done;
  assert.equal(r.code, 0, r.output);
  assert.ok(await gone(json(p.dir, 'server.json').pid));
});

test('SIGTERM stops Cypress and the app', async (t) => {
  const p = await project(t);
  const { child, done } = start(p, [], { FAKE_HANG: '1' });
  for (let i = 0; i < 200 && unused(p.dir); i += 1) await new Promise((r) => { setTimeout(r, 50); });
  assert.ok(!unused(p.dir), 'Cypress is running');
  child.kill('SIGTERM');
  const r = await done;
  assert.equal(r.code, 143, r.output);
  assert.ok(await gone(json(p.dir, 'server.json').pid));
  assert.ok(await gone(json(p.dir, 'cypress.json').pid));
});

test('refuses a port that is already in use and does not touch that process', async (t) => {
  const p = await project(t);
  const other = createServer().listen(p.port, '127.0.0.1');
  t.after(() => other.close());
  await new Promise((r) => { other.once('listening', r); });
  const r = await start(p).done;
  assert.equal(r.code, 1);
  assert.match(r.output, /already in use/);
  assert.ok(!existsSync(path.join(p.dir, 'server.json')));
  assert.ok(other.listening);
});

test('external target: no app is started and only smoke specs run', async (t) => {
  const p = await project(t);
  const r = await start(p, [], { CYPRESS_BASE_URL: 'https://staging.example.com' }).done;
  assert.equal(r.code, 0, r.output);
  assert.ok(!existsSync(path.join(p.dir, 'server.json')));
  assert.deepEqual(json(p.dir, 'cypress.json').args.slice(-2), ['--spec', 'cypress/e2e/**/*.smoke.cy.ts']);
});

test('external target: other specs are refused', async (t) => {
  for (const args of [['--spec', 'cypress/e2e/notes.cy.ts'], ['--spec=a.smoke.cy.ts,b.cy.ts'], ['-s', 'cypress/e2e/**/*.cy.ts']]) {
    const p = await project(t);
    const r = await start(p, args, { CYPRESS_BASE_URL: 'https://staging.example.com' }).done;
    assert.equal(r.code, 2, r.output);
    assert.ok(unused(p.dir));
  }
});

test('a loopback CYPRESS_BASE_URL runs all specs against the app that is already there', async (t) => {
  const p = await project(t);
  const r = await start(p, [], { CYPRESS_BASE_URL: `http://127.0.0.1:${p.port}` }).done;
  assert.equal(r.code, 0, r.output);
  assert.ok(!json(p.dir, 'cypress.json').args.includes('--spec'));
});

test('own arguments reach Cypress and --browser is not doubled', async (t) => {
  const p = await project(t);
  await start(p, ['--browser', 'edge', '--spec', 'cypress/e2e/a.cy.ts']).done;
  const { args } = json(p.dir, 'cypress.json');
  assert.deepEqual(args, ['run', '--posix-exit-codes', '--browser', 'edge', '--spec', 'cypress/e2e/a.cy.ts']);
});

test('refuses Cypress Cloud and empty runs, and hides a record key from Cypress', async (t) => {
  for (const args of [['--record'], ['--record=true'], ['--key', 'x'], ['-k', 'x'], ['--parallel'], ['--pass-with-no-tests']]) {
    const p = await project(t);
    const r = await start(p, args).done;
    assert.equal(r.code, 2, `${args}: ${r.output}`);
    assert.ok(unused(p.dir));
  }
  const p = await project(t);
  await start(p, [], { CYPRESS_RECORD_KEY: 'secret' }).done;
  assert.equal(json(p.dir, 'cypress.json').env.CYPRESS_RECORD_KEY, undefined);
});

test('says so when cypress is not installed', async (t) => {
  const p = await project(t);
  rmSync(path.join(p.dir, 'bin', 'cypress'));
  const r = await start(p, [], { PATH: `${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin` }).done;
  assert.equal(r.code, 1);
  assert.match(r.output, /cypress.*(not found|ENOENT)/i);
  assert.ok(await gone(json(p.dir, 'server.json').pid));
});
