import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./check-log-line.mjs', import.meta.url));
const good = { time: '2026-01-02T03:04:05.678Z', level: 'info', service: 'api', msg: 'x', requestId: 'req-12345678' };
const run = (input, ...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8' });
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
]) {
  test(`${name} fails, without printing the value`, () => {
    const r = run(line(patch));
    assert.equal(r.code, 1);
    assert.ok(r.text.includes(want), r.text);
    assert.ok(!r.text.includes('LEAK'));
  });
}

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
