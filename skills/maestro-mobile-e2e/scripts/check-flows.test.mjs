// node --test scripts/check-flows.test.mjs   Runs check-flows.mjs against good and bad flows in a temporary folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./check-flows.mjs', import.meta.url));
const good = 'appId: com.acme.shop\n---\n- launchApp\n- assertVisible:\n    id: welcome-title\n';
const flow = (...commands) => `appId: com.acme.shop\n---\n- launchApp\n${commands.join('\n')}\n`;
const ok = '- assertVisible: Welcome';

function run(files, args = []) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-flows-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), text);
    }
    const r = spawnSync(process.execPath, [script, path.join(dir, '.maestro'), ...args.map((a) => a.replace('DIR', dir))], { encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const one = (text, args) => run({ '.maestro/a.yaml': text }, args);
function accepts(name, text, args) {
  test(`accepts: ${name}`, () => { const r = one(text, args); assert.equal(r.code, 0, r.out); });
}
function rejects(name, text, message, args) {
  test(`rejects: ${name}`, () => {
    const r = one(text, args);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, message);
    assert.match(r.out, /a\.yaml/);
  });
}

accepts('a plain flow', good);
accepts('Windows line endings', good.replaceAll('\n', '\r\n'));
accepts('a quoted appId and an inline assert', 'appId: "com.acme.shop" # shop\n---\n- assertVisible: {id: x}\n');
accepts('an appId from a variable', 'appId: ${MAESTRO_APP_ID}\n---\n- assertTrue: ${output.ok}\n');
accepts('indented commands', 'appId: a.b.c\n---\n  - launchApp\n  - assertNotVisible: Error\n');

rejects('no appId', 'tags: [smoke]\n---\n- assertVisible: a\n', /no appId/);
rejects('only commands', '- launchApp\n- assertVisible: a\n', /no appId/);
rejects('an appId only in a comment', '# appId: a.b.c\nname: x\n---\n- assertVisible: a\n', /no appId/);
rejects('an appId only inside another key', 'env:\n  appId: a.b.c\n---\n- assertVisible: a\n', /no appId/);
rejects('the placeholder appId', good.replace('com.acme.shop', 'com.example.app'), /replace the placeholder/);
rejects('a web flow', 'url: https://example.com\n---\n- assertVisible: a\n', /web flow/);
rejects('an empty file', '', /no appId/);

rejects('no assertion', flow('- tapOn: Go'), /no assert/);
rejects('a commented assertion', flow('# - assertVisible: Welcome'), /no assert/);
rejects('an assertion that is only text', flow('- inputText: "assertVisible: x"'), /no assert/);
rejects('an optional assertion', flow('- assertVisible:', '    id: a', '    optional: true'), /no assert/);
rejects('an inline optional assertion', flow('- assertVisible: {id: a, optional: true}'), /no assert/);
rejects('an assertion only inside a condition', flow('- runFlow:', '    when:', '      visible: Help', '    commands:', '      - assertVisible: Help'), /no assert/);
rejects('an assertion only in the header hook', 'appId: a.b.c\nonFlowComplete:\n  - assertVisible: a\n---\n- launchApp\n', /no assert/);
rejects('an AI assertion', flow(ok, '- assertWithAI:', '    assertion: looks right'), /hosted AI/);
rejects('an AI text extraction', flow(ok, '- extractTextWithAI: the code'), /hosted AI/);
accepts('an optional tap', flow('- tapOn:', '    text: Allow', '    optional: true', ok));

rejects('a literal password in env', 'appId: a.b.c\nenv:\n  USER_PASSWORD: hunter2hunter2\n---\n- assertVisible: a\n', /literal secret/);
rejects('a literal password in runFlow env', flow(ok, '- runFlow:', '    file: subflows/x.yaml', '    env:', '      password: "hunter2hunter2"'), /literal secret/);
rejects('a literal token in env', 'appId: a.b.c\nenv:\n  API_TOKEN: abc\n---\n- assertVisible: a\n', /literal secret/);
rejects('typing a literal into a password field', flow('- tapOn:', '    id: password-field', '- inputText: hunter2hunter2', ok), /literal secret/);
rejects('typing a literal inline object into a password field', flow('- tapOn: Password', '- inputText: {text: hunter2hunter2}', ok), /literal secret/);
rejects('typing a literal text key into a password field', flow('- tapOn:', '    id: pin', '- inputText:', '    text: "123456"', ok), /literal secret/);
rejects('a token anywhere', flow('- openLink: demo://x?t=eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl', ok), /literal secret/); // validate-ok: made-up token, must be rejected
rejects('a default value for a secret variable', flow('- tapOn:', '    id: password', '- inputText: ${MAESTRO_PASSWORD || "hunter2hunter2"}', ok), /literal secret/);
accepts('a secret from a variable', flow('- tapOn:', '    id: password-field', '- eraseText', '- inputText: ${MAESTRO_E2E_TEST_USER_PASSWORD}', ok));
accepts('a secret variable passed on', 'appId: a.b.c\nenv:\n  PASSWORD: ${MAESTRO_E2E_TEST_USER_PASSWORD}\n---\n- assertVisible: a\n');
accepts('names that only contain pass or pin', 'appId: a.b.c\nenv:\n  COMPASS: north\n  SHIPPING: fast\n---\n- assertVisible: a\n');
accepts('typing into another field', flow('- tapOn:', '    id: pineapple-search', '- inputText: fruit', ok));
test('a literal secret is not printed', () => {
  assert.doesNotMatch(one('appId: a.b.c\nenv:\n  USER_PASSWORD: hunter2hunter2\n---\n- assertVisible: a\n').out, /hunter2/);
});

const wait = (ms) => flow('- extendedWaitUntil:', '    visible: Welcome', `    timeout: ${ms}`, ok);
accepts('a wait at the limit', wait(30000));
rejects('a wait above the limit', wait(30001), /30001 ms/);
rejects('a wait written with a separator', wait('60_000'), /60000 ms/);
rejects('an inline wait above the limit', flow('- waitForAnimationToEnd: {timeout: 90000}', ok), /90000 ms/);
accepts('a raised limit', wait(45000), ['--max-wait', '45000']);
rejects('a busy loop', flow('- evalScript: ${const t = Date.now(); while (Date.now() - t < 5000) {}}', ok), /busy wait/);
rejects('a wait that expects a timeout', flow('- extendedWaitUntil:', '    visible: never', '    timeout: 5000', '    optional: true', ok), /fixed wait/);

test('reads sub-folders and .yml, skips config.yaml', () => {
  const r = run({ '.maestro/config.yaml': 'flows: ["**"]\n', '.maestro/a.yaml': good, '.maestro/pay/b.yml': flow('- tapOn: Go') });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /pay\/b\.yml: no assert/);
  assert.doesNotMatch(r.out, /config\.yaml/);
});
test('a sub-flow needs no assertion but keeps the other rules', () => {
  assert.equal(run({ '.maestro/a.yaml': good, '.maestro/subflows/s.yaml': flow('- tapOn: Go') }).code, 0);
  assert.match(run({ '.maestro/a.yaml': good, '.maestro/subflows/s.yaml': wait(60000) }).out, /60000 ms/);
});
test('no flows, or only sub-flows, fails', () => {
  assert.equal(run({ '.maestro/config.yaml': 'flows: ["**"]\n' }).code, 1);
  assert.equal(run({ '.maestro/subflows/s.yaml': good }).code, 1);
  assert.equal(run({ 'other/a.yaml': good }).code, 1);
});
test('wrong arguments exit 2', () => {
  assert.equal(one(good, ['--nope']).code, 2);
  assert.equal(one(good, ['--max-wait', 'x']).code, 2);
  assert.equal(spawnSync(process.execPath, [script]).status, 2);
});

const report = (...names) => `<?xml version='1.0'?>\n<testsuites><testsuite>${names.map((n) => `<testcase id="${n}" name="${n}" status="SUCCESS"/>`).join('')}</testsuite></testsuites>`;
test('every flow must be in the report', () => {
  const files = { '.maestro/a.yaml': good, '.maestro/pay/b.yaml': `name: Pay &amp; go\n${good}`, '.maestro/subflows/s.yaml': good };
  const at = ['--junit', 'DIR/r.xml'];
  assert.equal(run({ ...files, 'r.xml': report('a', 'Pay &amp;amp; go') }, at).code, 0);
  const missing = run({ ...files, 'r.xml': report('a') }, at);
  assert.equal(missing.code, 1);
  assert.match(missing.out, /pay\/b\.yaml: did not run/);
  assert.equal(run(files, at).code, 1);
});
test('two flows with one name are refused', () => {
  const r = run({ '.maestro/a.yaml': good, '.maestro/pay/a.yaml': good });
  assert.equal(r.code, 1);
  assert.match(r.out, /same name/);
});

const tagged = (tags) => good.replace('---\n', `${tags}---\n`);
test('a quarantined flow may be left out of the run, any other flow may not', () => {
  for (const tags of ['tags:\n  - pay\n  - quarantine # issue 12\n', 'tags: [pay, "quarantine"]\n']) {
    const r = run({ '.maestro/a.yaml': good, '.maestro/q.yaml': tagged(tags), 'r.xml': report('a') }, ['--junit', 'DIR/r.xml']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /1 quarantined/);
  }
  for (const tags of ['tags: [quarantined]\n', '# tags: [quarantine]\n', 'env:\n  tags: quarantine\n']) {
    const r = run({ '.maestro/a.yaml': good, '.maestro/q.yaml': tagged(tags), 'r.xml': report('a') }, ['--junit', 'DIR/r.xml']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /q\.yaml: did not run/);
  }
});
test('a run with every flow in quarantine fails', () => {
  const r = run({ '.maestro/a.yaml': tagged('tags: [quarantine]\n') });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /every flow is in quarantine/);
});
test('a quarantined flow keeps the other rules', () => {
  const r = run({ '.maestro/a.yaml': good, '.maestro/q.yaml': tagged('tags: [quarantine]\n').replace('assertVisible', 'tapOn') });
  assert.match(r.out, /q\.yaml: no assert/);
});
