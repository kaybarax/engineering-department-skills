import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./check-log-line.mjs', import.meta.url));
const good = { time: '2026-01-02T03:04:05.678Z', level: 'info', service: 'api', msg: 'x', requestId: 'req-12345678' };
const run = (input, ...args) => start({}, script, input, ...args);
const start = (env, file, input, ...args) => {
  const r = spawnSync(process.execPath, [file, ...args], { input, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
  return { code: r.status, text: r.stdout + r.stderr };
};
const line = (patch = {}, drop) => {
  const o = { ...good, ...patch };
  if (drop) delete o[drop];
  return JSON.stringify(o);
};

test('correct lines pass', () => {
  const span = { trace_id: 'a'.repeat(32), span_id: 'b'.repeat(16) };
  const r = run([line(), line({ ...span, password: '[Redacted]', nested: { token: '[Redacted]', time: 1, msg: 2 } }), line({}, 'requestId'), ''].join('\n'), '--service', 'api', '--request-id', 'req-12345678', '--min-lines', '3');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /OK: 3 line/);
});

for (const key of ['time', 'level', 'service', 'msg']) {
  test(`a missing ${key} fails and is named`, () => {
    const r = run(line({}, key));
    assert.equal(r.code, 1);
    assert.match(r.text, new RegExp(`line 1: ${key}: missing`));
  });
}

for (const [name, patch, want] of [
  ['numeric level (Pino default)', { level: 30 }, 'level: not one of'],
  ['level of another library', { level: 'verbose' }, 'level: not one of'],
  ['epoch time (Pino default)', { time: 1767323045678 }, 'time: not ISO'],
  ['local time', { time: '2026-01-02T03:04:05+01:00' }, 'time: not ISO'],
  ['impossible time', { time: '2026-13-41T03:04:05Z' }, 'time: not ISO'],
  ['empty service', { service: '' }, 'service: not text'],
  ['object message', { msg: {} }, 'msg: not text'],
  ['forged request ID', { requestId: 'a b' }, 'requestId: does not match'],
  ['trace_id without span_id', { trace_id: 'a'.repeat(32) }, 'span_id: missing'],
  ['all-zero trace_id', { trace_id: '0'.repeat(32), span_id: 'b'.repeat(16) }, 'trace_id: not 32'],
  ['unredacted secret', { a: [{ 'X-Api-Key': 'LEAK' }] }, 'a.0.X-Api-Key: looks like'],
  ['unredacted header', { Authorization: 'LEAK' }, 'Authorization: looks like'],
  ['number under a secret key', { token: 482913 }, 'token: looks like'],
  ['list under a secret key', { password: ['LEAK'] }, 'password: looks like'],
  ['object under a secret key', { a: { token: { id: 'LEAK', b: '[Redacted]' } } }, 'a.token: looks like'],
  ['short key name', { pwd: 'LEAK' }, 'pwd: looks like'],
  ['request body', { requestBody: 'LEAK' }, 'requestBody: looks like'],
  ['request headers', { request_headers: { 'x-a': 'LEAK' } }, 'request_headers: looks like'],
  ['value in brackets', { password: '[LEAK]' }, 'password: looks like'],
]) {
  test(`${name} fails, without printing the value`, () => {
    const r = run(line(patch));
    assert.equal(r.code, 1);
    assert.ok(r.text.includes(want), r.text);
    assert.ok(!r.text.includes('LEAK'));
  });
}

test('keys that only speak about a secret pass', () => {
  const r = run(line({ cookieConsent: 'all', passwordChangedAt: '2026-01-02', secretary: 'Ann', hasPassword: true, maxTokens: 5, tokenCount: 3, primaryKey: 'id', password: null, token: ['[Redacted]'], body: '[Omitted]' }));
  assert.equal(r.code, 0, r.text);
});

test('the value of a variable with a secret name fails and is not printed', () => {
  const env = { API_KEY: 'LEAK-5f2b9e', DB_PASSWORD: 'a"b\\LEAK', SHORT_TOKEN: 'info', PUBLIC_KEY: 'LEAK-public' };
  for (const name of ['API_KEY', 'DB_PASSWORD']) {
    const r = start(env, script, line({ msg: `using ${env[name]}` }));
    assert.equal(r.code, 1);
    assert.ok(r.text.includes(`contains the value of ${name}`), r.text);
    assert.ok(!r.text.includes('LEAK'));
  }
  assert.equal(start(env, script, line({ note: 'LEAK-public' })).code, 0);
});

test('variables of the shell, paths and plain words are not searched for; the last are named', () => {
  const dir = path.dirname(script);
  const env = {
    PWD: dir, OLDPWD: dir, TERM_SESSION_ID: 'w0t0p0-1234', CLAUDE_CODE_SESSION_ID: 'w0t0p0-1234', SECURITYSESSIONID: 'w0t0p0-1234', DESKTOP_SESSION: 'plasmawayland',
    DB_PASSWORD_FILE: '/run/secrets/db', GOOGLE_CREDENTIALS: '/run/keys/google.json', SIGNING_SECRET: dir, POSTGRES_PASSWORD: 'postgres', AUTH_COOKIE_NAME: 'access_token',
  };
  const r = start(env, script, line({ msg: 'postgres w0t0p0-1234 plasmawayland /run/secrets/db /run/keys/google.json access_token', stack: `Error: x\n    at f (${dir}/a.js:1:2)` }));
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /POSTGRES_PASSWORD.*--forbid/);
  assert.equal(start(env, script, line({ msg: 'postgres' }), '--forbid', 'postgres').code, 1);
});

test('secrets that resemble a path or a word are still found', () => {
  const env = { AWS_SECRET_ACCESS_KEY: '/x8fQ2LkM9/bPzR7tYw3', SESSION_SECRET: 'LEAKleakLEAK', APP_PASSWORD: 'hunter22', BW_SESSION: 'LEAK-session', WEBHOOK_SECRET: 'correcthorsebattery' };
  for (const name of Object.keys(env)) assert.match(start(env, script, line({ msg: `x ${env[name]}` })).text, new RegExp(`contains the value of ${name}`));
});

test('it runs through a symlinked file and a symlinked folder', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-log-line-'));
  try {
    symlinkSync(script, path.join(dir, 'file.mjs'));
    symlinkSync(path.dirname(script), path.join(dir, 'folder'));
    for (const file of [path.join(dir, 'file.mjs'), path.join(dir, 'folder', path.basename(script))]) {
      assert.equal(start({}, file, 'plain').code, 1);
      assert.match(start({}, file, line()).text, /OK: 1 line/);
      assert.equal(spawnSync(process.execPath, ['--preserve-symlinks', '--preserve-symlinks-main', file], { input: 'plain' }).status, 1);
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

const redact = ['../src/logging/redact.ts', '../assets/src/logging/redact.ts'].map((p) => fileURLToPath(new URL(p, import.meta.url))).find(existsSync);
test('the key rules are those of redact.ts', { skip: redact ? false : 'no redact.ts beside this script' }, () => {
  const rules = (file) => {
    const block = readFileSync(file, 'utf8').split(/\/\/ key-rules:start.*\n/)[1]?.split('// key-rules:end')[0];
    assert.ok(block, `no key rules in ${file}`);
    return block;
  };
  const untyped = rules(redact).replace(/: (?:string|unknown)(?:\[\])?(?=[,)]| \{)/g, '');
  assert.equal(rules(script).replace('export function', 'function'), untyped);
});

test('text that is not a JSON object fails', () => {
  for (const bad of ['plain', '[1]', 'null', '"x"', '{"a":']) assert.equal(run(bad).code, 1, bad);
  assert.equal(run(`${line()}\n  at stack (x.js:1)`).code, 1);
});

test('a key written twice fails, nested ones do not count', () => {
  assert.match(run(line().replace('{', '{"trace_id":"x","trace_id":"y",')).text, /trace_id: written twice/);
  assert.equal(run(line({ a: { msg: 1 }, b: { msg: 1 }, note: '"msg": "x", {' })).code, 0);
});

test('forbidden text fails in raw and in escaped form and is not printed', () => {
  for (const secret of ['hunter2', 'a"b\\c']) {
    const r = run(line({ note: `x ${secret}` }), '--forbid', 'other', '--forbid', secret);
    assert.equal(r.code, 1);
    assert.match(r.text, /forbidden text #2/);
    assert.ok(!r.text.includes(secret));
  }
  assert.equal(run(line(), '--forbid', 'hunter2').code, 0);
});

test('wrong service, unseen request ID, no input and too few lines fail', () => {
  assert.equal(run(line(), '--service', 'other').code, 1);
  assert.equal(run(line(), '--request-id', 'req-99999999').code, 1);
  assert.equal(run('').code, 1);
  assert.equal(run('\n\n').code, 1);
  assert.equal(run(line(), '--min-lines', '2').code, 1);
});

test('wrong arguments exit 2', () => {
  for (const args of [['--nope', 'x'], ['--service'], ['--forbid', ''], ['--min-lines', '0']]) assert.equal(run(line(), ...args).code, 2, args.join(' '));
});
