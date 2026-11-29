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
http.createServer((q, s) => { const page = process.argv.includes('--spa');
  s.statusCode = (page || q.url === (process.env.SERVE_READY ?? '/health/ready')) && Date.now() - at > 300 && !process.argv.includes('--never') ? 200 : 503;
  if (page && q.url !== '/api/up') s.setHeader('content-type', 'text/html; charset=utf-8');
  s.end(); }).listen(Number(process.env.PORT), '127.0.0.1');
if (process.argv.includes('--dies')) setTimeout(() => process.exit(0), 1500);
`;
const CYPRESS = `#!/usr/bin/env node
const fs = require('node:fs');
if (process.argv.includes('--help')) { console.log(process.env.FAKE_OLD ? 'Options:' : 'Options: --posix-exit-codes'); process.exit(0); }
fs.writeFileSync('cypress.json', JSON.stringify({ pid: process.pid, args: process.argv.slice(2), env: process.env }));
const r = process.env.FAKE_REPORT ?? 'pass';
if (r !== 'none') {
  fs.mkdirSync('reports/cypress', { recursive: true });
  fs.writeFileSync('reports/cypress/a.xml', '<testsuites tests="1"><testsuite name="s"><testcase name="t" classname="t">' + (r === 'fail' ? '<failure message="no"/>' : '') + '</testcase></testsuite></testsuites>');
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
  for (const k of Object.keys(base)) if (/^(CYPRESS_|E2E_|FAKE_|AUTH_|PORT$|APP_ENV$)/i.test(k)) delete base[k];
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
const SMOKE = '**/*.smoke.cy.ts,**/*.smoke.cy.tsx,**/*.smoke.cy.js,**/*.smoke.cy.jsx';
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
  assert.deepEqual(json(p.dir, 'cypress.json').args.slice(-2), ['--spec', SMOKE]);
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
  await start(p, ['--browser', 'edge', '--headed', '--spec', 'cypress/e2e/a.cy.ts']).done;
  const { args } = json(p.dir, 'cypress.json');
  assert.deepEqual(args, ['run', '--browser', 'edge', '--posix-exit-codes', '--headed', '--spec', 'cypress/e2e/a.cy.ts']);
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
  assert.ok(!existsSync(path.join(p.dir, 'server.json')), 'found before the app is started');
});

const STAGING = { E2E_BASE_URL: 'https://staging.example.com' };
test('external target: every way round the smoke rule is refused before Cypress starts', async (t) => {
  const smoke = ['--spec', 'a.smoke.cy.ts'];
  for (const args of [
    [...smoke, '--spec', 'b.cy.ts'], [...smoke, '-s', 'b.cy.ts'], ['-sb.cy.ts'], [...smoke, '-sb.cy.ts'], ['-s=b.cy.ts'],
    ['--config', 'baseUrl=https://other.example'], ['--config=specPattern=**/*.cy.ts'], ['-c', 'baseUrl=x'], ['-cbaseUrl=x'], ['--config-file', 'x.ts'], ['-C', 'x.ts'], ['-Cx.ts'],
    ['-P', '../other'], ['-P../other'], ['--project=../other'], ['-kABC'], ['-qkABC'], ['--env', 'a=1'], ['-ea=1'], ['-x', 'a=1'], ['--reporter', 'spec'], ['-rspec'], ['-o', 'x'],
    ['--spe', 'b.cy.ts'], ['--', '--spec', 'b.cy.ts'], ['b.cy.ts'], ['--no-exit'], ['--component'], ['--group', 'x'], ['--Spec', 'b.cy.ts'],
    ['--spec', '{b.cy.ts,a.smoke.cy.ts}'], ['--spec', '+(b.cy.ts|a.smoke.cy.ts)'], ['--spec', '+(b.cy.ts|a).smoke.cy.ts'], ['--spec', 'b.cy.[t]s'], ['--spec', '["b.cy.ts"]'], ['--spec', 'a.smoke.cy.ts\nb.cy.ts'], ['--spec', ''], ['--spec'], ['--spec', '--headed'],
  ]) {
    const p = await project(t);
    const r = await start(p, args, STAGING).done;
    assert.equal(r.code, 2, `${args}: ${r.output}`);
    assert.ok(unused(p.dir), String(args));
  }
});

test('external target: smoke specs by name and in JavaScript are accepted', async (t) => {
  for (const spec of ['cypress/e2e/a.smoke.cy.js', 'a.smoke.cy.ts, b/*.smoke.cy.tsx']) {
    const p = await project(t);
    const r = await start(p, ['--spec', spec], STAGING).done;
    assert.equal(r.code, 0, r.output);
    assert.equal(json(p.dir, 'cypress.json').env.CYPRESS_BASE_URL, STAGING.E2E_BASE_URL);
  }
});

test('a host that only looks local is external, and so is a sign-in origin elsewhere', async (t) => {
  for (const env of ['http://127.0.0.1:3000@evil.example', 'http://localhost.evil.example', 'http://127.0.0.1.evil.example', 'http://localhost@evil.example', 'http://evil.example#127.0.0.1', 'http://evil.example\\@127.0.0.1']
    .map((E2E_BASE_URL) => ({ E2E_BASE_URL })).concat([{ E2E_BASE_URL: 'http://127.0.0.1:1', AUTH_REDIRECT_URI: 'https://gw.example/api/v1/auth/callback' }])) {
    const p = await project(t);
    const r = await start(p, ['--spec', 'b.cy.ts'], env).done;
    assert.equal(r.code, 2, `${JSON.stringify(env)}: ${r.output}`);
  }
});

test('the target comes from E2E_BASE_URL or CYPRESS_BASE_URL; a conflict or another scheme is refused; no credentials are printed', async (t) => {
  for (const env of [{ ...STAGING, CYPRESS_BASE_URL: 'http://127.0.0.1:1' }, { E2E_BASE_URL: 'file:///etc' }, { E2E_BASE_URL: 'staging' }]) {
    const p = await project(t);
    assert.equal((await start(p, [], env).done).code, 2, JSON.stringify(env));
  }
  for (const name of ['E2E_BASE_URL', 'CYPRESS_BASE_URL']) {
    const p = await project(t);
    const r = await start(p, ['--spec', 'b.cy.ts'], { [name]: 'https://bob:hunter2@staging.example.com/?token=s3cret' }).done;
    assert.equal(r.code, 2);
    assert.doesNotMatch(r.output, /hunter2|s3cret/);
    const bad = await start(p, [], { [name]: 'https://bob:hunter2@' }).done;
    assert.doesNotMatch(bad.output, /hunter2/);
    const attached = await start(p, ['--config=baseUrl=https://bob:hunter2@x.example']).done;
    assert.doesNotMatch(attached.output, /hunter2/);
  }
});

test('no CYPRESS_* variable changes the configuration, in any case', async (t) => {
  const p = await project(t);
  const set = { CYPRESS_RETRIES: '2', CYPRESS_retries: '2', cypress_retries: '2', CYPRESS_baseUrl: 'https://x.example', cypress_base_url: 'https://x.example', CYPRESS_SPEC_PATTERN: '**/*', CYPRESS_PROJECT_ID: 'x', CYPRESS_CONFIG_FILE: 'x', npm_config_cypress_record_key: 'k', CYPRESS_INTERNAL_ENV: 'x' };
  const r = await start(p, [], { ...set, CYPRESS_CACHE_FOLDER: '/cache' }).done;
  assert.equal(r.code, 0, r.output);
  const { env } = json(p.dir, 'cypress.json');
  for (const k of Object.keys(set)) assert.equal(env[k], undefined, k);
  assert.equal(env.CYPRESS_CACHE_FOLDER, '/cache');
  assert.equal(env.CYPRESS_BASE_URL, `http://127.0.0.1:${p.port}`);
  assert.match(r.output, /not passed to Cypress: .*CYPRESS_RETRIES/);
  assert.doesNotMatch(r.output, /x\.example/);
});

test('an old Cypress without --posix-exit-codes: the flag is left out and any failure is exit 1', async (t) => {
  for (const [given, wanted] of [['0', 0], ['1', 1], ['7', 1]]) {
    const p = await project(t);
    const r = await start(p, [], { FAKE_OLD: '1', FAKE_CODE: given }).done;
    assert.equal(r.code, wanted, r.output);
    assert.ok(!json(p.dir, 'cypress.json').args.includes('--posix-exit-codes'));
  }
});

test('a failure in the report fails the run although Cypress exits 0', async (t) => {
  const p = await project(t);
  assert.equal((await start(p, [], { FAKE_REPORT: 'fail' }).done).code, 1);
});

test('a second signal during cleanup does not leave a stubborn app', async (t) => {
  for (const [first, second] of [['SIGTERM', 'SIGTERM'], ['SIGINT', 'SIGTERM'], ['SIGTERM', 'SIGHUP']]) {
    const p = await project(t);
    const { child, done } = start(p, [], { FAKE_HANG: '1', E2E_SERVER_COMMAND: 'node server.cjs --deaf' });
    for (let i = 0; i < 200 && unused(p.dir); i += 1) await new Promise((r) => { setTimeout(r, 50); });
    child.kill(first);
    for (let i = 0; i < 3; i += 1) {
      await new Promise((r) => { setTimeout(r, 300); });
      child.kill(second);
    }
    const r = await done;
    assert.equal(r.code, { SIGTERM: 143, SIGINT: 130 }[first], r.output);
    assert.ok(await gone(json(p.dir, 'server.json').pid), `${first} ${second}`);
  }
});

test('a signal during the normal cleanup does not leave a stubborn app', async (t) => {
  const p = await project(t);
  const { child, done } = start(p, [], { E2E_SERVER_COMMAND: 'node server.cjs --deaf' });
  for (let i = 0; i < 200 && !existsSync(path.join(p.dir, 'reports/e2e-cypress.xml')); i += 1) await new Promise((r) => { setTimeout(r, 50); });
  await new Promise((r) => { setTimeout(r, 300); });
  child.kill('SIGTERM');
  await done;
  assert.ok(await gone(json(p.dir, 'server.json').pid));
});

test('an HTML page for every path is not readiness; E2E_READY_PATH names another path', async (t) => {
  const spa = await project(t);
  const r = await start(spa, ['--server-timeout', '2'], { E2E_SERVER_COMMAND: 'node server.cjs --spa' }).done;
  assert.equal(r.code, 1);
  assert.match(r.output, /HTML page/);
  for (const [E2E_READY_PATH, command] of [['/api/up', 'node server.cjs'], ['/api/up', 'node server.cjs --spa'], ['/', 'node server.cjs --spa']]) {
    const p = await project(t);
    assert.equal((await start(p, ['--server-timeout', '5'], { E2E_READY_PATH, SERVE_READY: '/api/up', E2E_SERVER_COMMAND: command }).done).code, 0, E2E_READY_PATH);
  }
  for (const E2E_READY_PATH of ['//evil.example/', 'http://evil.example', '/\\evil.example', '@evil.example/', '/a?b']) {
    const p = await project(t);
    assert.equal((await start(p, [], { E2E_READY_PATH }).done).code, 2, E2E_READY_PATH);
  }
});
