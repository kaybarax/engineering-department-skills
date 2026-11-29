// node --test scripts/check-flows.test.mjs   Runs check-flows.mjs against good and bad flows in a temporary folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
accepts('indented commands', 'appId: a.b.c\n---\n  - launchApp\n  - assertVisible: Welcome\n');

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

// --- YAML spellings. What Maestro 2.11.0 reads the same must be judged the same; anything else is refused by name.
for (const [name, value] of [['a quoted key', '    "optional": true'], ['True', '    optional: True'], ['TRUE', '    optional: TRUE'], ['a string', '    optional: "true"'], ['yes', '    optional: yes'],
  ['1', '    optional: 1'], ['a value on the next line', '    optional:\n      true'], ['a space before the colon', '    optional : true'], ['an unknown word', '    optional: ${X}']]) {
  rejects(`an optional assertion: ${name}`, flow('- assertVisible:', '    id: a', value), /no assert|optional must be/);
}
for (const command of ['- assertVisible: {id: a, "optional": true}', '- assertVisible: {"id":"a","optional":true}', '- {assertVisible: {id: a, optional: True}}', '- assertVisible: {\n    id: a,\n    optional: true\n  }',
  '- "assertVisible":\n    id: a\n    optional: true', '- assertTrue: {condition: "${output.ok}", optional: true}', '- assertVisible:\n    optional: true\n    id: a']) {
  rejects(`an optional assertion: ${JSON.stringify(command)}`, flow(command), /no assert/);
}
accepts('optional: false', flow('- assertVisible:', '    id: a', '    optional: False'));
accepts('a quoted command', flow('- "assertVisible": Welcome'));
accepts('a command with a space before the colon', flow('- assertVisible : Welcome'));
accepts('a flow map over several lines', flow('- assertVisible: {', '    id: a, # why', "    text: 'it''s'", '  }'));
accepts('assertion text that mentions optional', flow('- assertVisible: "optional: true"'));
accepts('assertion text that mentions optional, in a map', flow('- assertVisible:', '    text: "set optional: true"'));
accepts('a UTF-8 byte order mark', `\ufeff${good}`);
accepts('text over two lines', flow('- tapOn: a', '    long text', ok));
accepts('a block scalar', flow('- evalScript: |', '    ${output.x = 1}', '    # not a comment', ok));
accepts('a header that starts with ---', `---\n${good}`);
for (const [name, text, message] of [
  ['an anchor', flow('- tapOn: &x foo', ok), /anchor/], ['an alias', flow('- assertVisible: *x'), /alias/], ['a tag', flow('- assertVisible: !!str x'), /YAML tag/], ['a merge key', flow('- assertVisible:', '    <<: {id: a}'), /merge/],
  ['an explicit key', flow('- ? assertVisible', '  : x'), /explicit key/], ['a third document', `${good}---\n- inputText: x\n`, /more than two documents/], ['a document end', `${good}...\n`, /document end/],
  ['a directive', `%YAML 1.1\n---\n${good}`, /directive/], ['a duplicate key', flow('- assertVisible:', '    id: a', '    id: b'), /twice/], ['a duplicate header key', good.replace('---', 'tags: [quarantine]\ntags: [a]\n---'), /twice/],
  ['a tab', flow('- assertVisible:\tx'), /tab/], ['an unclosed quote', flow('- assertVisible: "x'), /quote/], ['an unclosed flow map', flow('- assertVisible: {id: x'), /flow/], ['a value that is a map on one line', flow('- tapOn: a: b'), /line 4/],
  ['two commands in one item', flow('- launchApp:', '  assertVisible: b'), /one command/], ['a lone carriage return', flow('- tapOn: a\r- inputText: x', ok), /line break|control/], ['a Unicode line break', flow('- tapOn: a\u2028- inputText: x', ok), /line break|control/],
  ['commands in a map', 'appId: a.b.c\n---\nlaunchApp:\n', /list of commands/], ['tags as text', good.replace('---', 'tags: quarantine\n---'), /tags must be a list/], ['bad indentation', flow('- assertVisible:', '    id: a', '      text: b: c'), /line/],
]) rejects(`YAML outside the subset: ${name}`, text, message);

for (const text of ['appId: a.b.c\nenv: {E2E_PASSWORD: hunter2}\n---\n- assertVisible: a\n', 'appId: a.b.c\nenv: {"E2E_PASSWORD":"hunter2"}\n---\n- assertVisible: a\n', 'appId: a.b.c\nenv:\n  E2E_PASSWORD:\n    hunter2\n---\n- assertVisible: a\n',
  'appId: a.b.c\nenv:\n  E2E_PASSWORD: >-\n    hunter2\n---\n- assertVisible: a\n', 'appId: a.b.c\nenv:\n  E2E_PWD : hunter2\n---\n- assertVisible: a\n', 'appId: a.b.c\nenv:\n  PIN: ${123456}\n---\n- assertVisible: a\n',
  flow(ok, '- runFlow: {file: subflows/x.yaml, env: {E2E_PASSWORD: hunter2}}'), flow(ok, '- launchApp:', '    arguments: {password: hunter2}'), flow(ok, '- runScript:', '    file: a.js', '    env:', '      TOKEN: "x${A}"'),
  flow('- tapOn: Password', '- "inputText": hunter2', ok), flow("- 'tapOn': Password", "- 'inputText' : hunter2", ok), flow('- "tapOn":', '    "id": "pwd"', '- inputText: hunter2', ok), flow('- tapOn:', '    id: pwd', '- inputText: hunter2', ok),
  flow('- tapOn: "\\u0070assword"', '- inputText: hunter2', ok), flow('- tapOn: userPwd2', '- inputText: hunter2', ok), flow('- tapOn:', '    below: Password', '- inputText: |', '    hunter2', ok), flow('- tapOn: Password', '- inputText:', '    hunter2', ok),
  flow('- {tapOn: {id: pwd}}', '- {inputText: {text: hunter2}}', ok), flow('- tapOn: Password', '- tapOn: Show password', '- inputText: hunter2', ok), flow('- tapOn: Password', '- pressKey: Tab', '- inputText: hunter2', ok),
  flow('- tapOn: Password', '- runFlow:', '    commands:', '      - inputText: hunter2', ok), flow('- setClipboard: hunter2', '- tapOn: Password', '- pasteText', ok), flow('- evalScript: ${output.password = "hunter2"}', ok),
  'appId: a.b.c\nonFlowStart:\n  - tapOn: Password\n  - inputText: hunter2\n---\n- assertVisible: a\n', flow('- tapOn: {id: forgot-password-field}', '- inputText: hunter2', ok),
]) {
  test(`rejects a literal secret: ${JSON.stringify(text)}`, () => {
    const r = one(text);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /literal secret/);
    assert.doesNotMatch(r.out, /hunter2/);
  });
}
const pw = '- inputText: ${MAESTRO_E2E_TEST_USER_PASSWORD}';
accepts('text after a forgotten-password link', flow('- tapOn: Forgot password?', '- inputText: user@example.com', ok));
accepts('text after a forgotten-password link with an id', flow('- tapOn:', '    id: forgot-password-link', '- inputText: user@example.com', ok));
accepts('text after the password and Tab', flow('- tapOn: Password', pw, '- pressKey: Tab', '- inputText: Berlin', ok));
accepts('text after the password and Enter', flow('- tapOn: Password', pw, '- pressKey: {key: enter}', '- inputText: Berlin', ok));
accepts('text in the next field', flow('- tapOn: Password', pw, '- tapOn: City', '- inputText: Berlin', ok));
accepts('text in a field above the password', flow('- tapOn:', '    above: Password', '- inputText: Berlin', ok));
accepts('a switch that only has a secret name', 'appId: a.b.c\nenv:\n  SHOW_PASSWORD: "true"\n---\n- assertVisible: a\n');
accepts('a comparison with a secret name', flow('- evalScript: ${output.same = output.password === "" }', ok));

// Ordinary flows: names that say where a secret is and not what it is, and taps on something that is no field.
const env = (name, value) => `appId: a.b.c\nenv:\n  ${name}: ${value}\n---\n- assertVisible: a\n`;
for (const [name, value] of [['TOKEN_URL', 'https://id.test.example.com/token'], ['tokenUrl', '"http://10.0.2.2:8080/token?grant=code"'], ['PASSWORD_RESET_URL', '/reset'], ['TOKEN_ENDPOINT', '${BASE}/token'], ['PASSWORD_FIELD', 'password-input'], ['PASSWORD_FIELD_ID', 'login.password'], ['PIN_LABEL', 'Your PIN'], ['passwordId', 'pwd'], ['SECRET_QUESTION_ID', 'q-1']]) {
  accepts(`env ${name}: ${value}`, env(name, value));
}
accepts('a script that keeps the address of a token service', flow('- evalScript: ${output.tokenUrl = "https://id.test.example.com/token"}', ok));
accepts('a field id from a variable', 'appId: a.b.c\nenv:\n  PASSWORD_FIELD: password-input\n---\n- tapOn:\n    id: ${PASSWORD_FIELD}\n- inputText: ${MAESTRO_E2E_TEST_USER_PASSWORD}\n- assertVisible: a\n');
for (const target of ['Boarding pass', 'Reset password', 'Reset your password', 'Continue without password', 'Send tokens', 'Pin chat', 'Unpin message', 'Sign in with a passcode', 'Change PIN', 'Season pass', 'Tokens', 'Get OTP', '{id: reset-password-button}', '{id: changePasswordLink}', '{text: Reset password, index: 0}', '{id: send_tokens}']) {
  accepts(`text after a tap on ${target}`, flow(`- tapOn: ${target}`, '- inputText: Berlin', ok));
}
for (const [name, value] of [['TOKEN_URL', 'hunter2'], ['PASSWORD_URL', 'https://me:hunter2@example.com/'], ['TOKEN_URL', 'https://example.com/?access_token=hunter2'], ['TOKEN_URL', 'https://example.com/#token=hunter2'], ['CURL_TOKEN', 'hunter2'], ['URL_PASSWORD', 'hunter2'], ['FIELD_PASSWORD', 'hunter2'], ['PASSWORD_ID_VALUE', 'hunter2'], ['PASSWORD_VALID', 'hunter2'], ['ID_TOKEN', 'hunter2'], ['TOKEN_URL', '"hunter2 https://x"'], ['TOKEN_URL', '${A || "hunter2"}']]) {
  test(`rejects a literal secret: env ${name}: ${value}`, () => {
    const r = one(env(name, value));
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /literal secret/);
    assert.doesNotMatch(r.out, /hunter2/);
  });
}
const type = '- inputText: hunter2';
for (const [name, ...lines] of [
  ['a name for a field that holds the secret itself', '- tapOn: Password', '- inputText: ${PASSWORD_FIELD}', '- runFlow:', '    file: s.yaml', '    env:', '      PASSWORD_FIELD: hunter2'],
  ['a name for an id that is pasted', '- tapOn: Password', '- setClipboard: ${passwordId}', '- pasteText', '- runFlow: {file: s.yaml, env: {passwordId: hunter2}}'],
  ['a button tapped with the cursor in the field', '- tapOn: Password', '- tapOn: Send tokens', type],
  ['a button of the field tapped with the cursor in the field', '- tapOn: Password', '- tapOn: {id: password-visibility-button}', type],
  ['a field below a title with an action', '- tapOn:', '    below: Reset password', type],
  ['a field and a title with an action', '- tapOn: {id: password, text: Reset password}', type],
  ['a name for a field that is defined elsewhere', '- tapOn: Password', '- inputText: ${E2E_PASSWORD_FIELD}', '# hunter2'],
  ['a script that keeps the secret as a field', '- evalScript: ${output.passwordField = "hunter2"}'],
  ['a script with the secret in the address', '- evalScript: ${output.tokenUrl = "hunter2"}'],
  ...['{id: reset-password-input}', '{id: reset-password-confirm}', '{id: change-password-new}', '{id: send-tokens-field}', 'Enter password', 'Your password', 'New password', 'Confirm password', 'Create password', 'Password (without spaces)', 'PIN code', 'Pin', 'Enter your PIN', '{id: user-pass}', '{id: db_pass}', 'Pass', 'Access token', 'API key', '{id: pin-entry}', '{id: login-password}', '{id: signIn.password}', '{id: unlock-pin}', '{id: boarding-password}', '"(Reset )?password"', 'One-time password'].map((t) => [t, `- tapOn: ${t}`, type]),
]) {
  test(`rejects a literal secret: ${name}`, () => {
    const r = one(flow(...lines, ok));
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /literal secret/);
    assert.doesNotMatch(r.out, /hunter2/);
  });
}

for (const value of ['${900000}', '\n      900000', '"900000"', '9e5', '0xDBBA0', '+60000', '${MAESTRO_LIMIT}', "'900_000'", '']) {
  rejects(`a wait written as ${JSON.stringify(value)}`, flow('- extendedWaitUntil:', '    visible: Welcome', `    timeout: ${value}`.trimEnd(), ok), /900000 ms|plain number/);
}
rejects('a wait in a flow map with quoted keys', flow('- waitForAnimationToEnd: {"timeout":90000}', ok), /90000 ms/);
rejects('a wait to settle above the limit', flow('- scrollUntilVisible:', '    element: x', '    waitToSettleTimeoutMs: 90000', ok), /90000 ms/);
rejects('a slow swipe above the limit', flow('- swipe: {direction: UP, duration: 90000}', ok), /90000 ms/);
rejects('a wait in a nested command', flow(ok, '- runFlow:', '    commands:', '      - repeat:', '          times: 2', '          commands:', '            - waitForAnimationToEnd:', '                timeout: 90000'), /90000 ms/);
rejects('a wait in a header hook', 'appId: a.b.c\nonFlowComplete:\n  - waitForAnimationToEnd: {timeout: 90000}\n---\n- assertVisible: a\n', /90000 ms/);
rejects('an optional wait, quoted', flow('- extendedWaitUntil:', '    visible: never', '    timeout: 5000', '    "optional": yes', ok), /fixed wait/);
rejects('an optional wait, in its selector', flow('- extendedWaitUntil:', '    visible: {id: never, optional: true}', '    timeout: 5000', ok), /fixed wait/);
rejects('a busy loop in a block scalar', flow('- evalScript: |', '    ${const t = Date.now();', '    while (', '      Date.now() - t < 5000) {}}', ok), /busy wait/);
accepts('a variable called timeout', 'appId: a.b.c\nenv:\n  timeout: 90000\n---\n- assertVisible: a\n');

for (const condition of ['true', '"true"', '1', 'yes', '${true}', '${1 == 1}', '${!false}', '${"a" === "a"}', '${true || output.ok}', '${output.ok || true}', '{condition: "${true}"}', '{condition: true}', '{}']) {
  rejects(`assertTrue ${condition}`, flow(`- assertTrue: ${condition}`), /always true/);
}
accepts('assertTrue of a value', flow('- assertTrue: ${output.count == 2}'));
accepts('assertTrue of a value in a map', flow('- assertTrue:', '    condition: ${output.count == 2}'));
for (const selector of ['".*"', '".+"', '"^.*$"', '"(.*)"', '"[\\\\s\\\\S]*"', '"(?s).*"', '".*+"', '"a|.*"', '".{3,}"', '"\\\\w+"', '""', '{id: ".*"}', '{text: .*, id: .+}', '{enabled: true}', '{index: 0}', '{label: the title}', '{below: ".*"}', '{}', '{traits: text}', '${".*"}']) {
  rejects(`assertVisible ${selector}`, flow(`- assertVisible: ${selector}`), /matches (any|every)/);
}
for (const selector of ['"Total: .*"', '"\\\\d+ items"', '"a|b"', '{id: ".*-title"}', '{text: ".*", id: title}', '{below: Title}', '{containsDescendants: [{id: a}]}', '${output.title}', '"Price (EUR"', '12']) {
  accepts(`assertVisible ${selector}`, flow(`- assertVisible: ${selector}`));
}
rejects('only negative assertions', flow('- assertNotVisible: Error'), /no assert.*appear/);
rejects('only a colour mode assertion', flow('- assertDarkMode'), /no assert/);
accepts('a negative and a positive assertion', flow('- assertNotVisible: Error', ok));
accepts('a screenshot assertion', flow('- assertScreenshot: home'));
rejects('a screenshot assertion that accepts any screen', flow('- assertScreenshot: {path: home, thresholdPercentage: 0}'), /always true/);

test('the tag is found in every spelling', () => {
  for (const tags of ['tags : [quarantine]\n', '"tags": [quarantine]\n', 'tags: [\n  a,\n  quarantine ]\n', 'tags:\n  [quarantine]\n', 'tags: ["quar\\x61ntine"]\n', 'tags:\n  - >-\n    quarantine\n', 'tags:\n- a\n# why\n\n- quarantine\n']) {
    const r = run({ '.maestro/a.yaml': good, '.maestro/q.yaml': tagged(tags), 'r.xml': report('a') }, ['--junit', 'DIR/r.xml']);
    assert.equal(r.code, 0, tags + r.out);
    assert.match(r.out, /1 quarantined/);
  }
});
test('the tag has no effect on a sub-flow, so it is refused there', () => {
  assert.match(run({ '.maestro/a.yaml': good, '.maestro/subflows/s.yaml': tagged('tags: [quarantine]\n') }).out, /subflows\/s\.yaml: .*quarantine/);
});

// --- The gate script, in the skill (assets/verify.d) or in a project (scripts/verify.d).
const here = path.dirname(script);
const gate = [path.join(here, '../assets/verify.d/78-mobile-e2e.sh'), path.join(here, 'verify.d/78-mobile-e2e.sh')].find((f) => existsSync(f));
function project(files, { commit = [], remove = [] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mobile-gate-'));
  try {
    mkdirSync(path.join(dir, 'scripts/verify.d'), { recursive: true });
    copyFileSync(gate, path.join(dir, 'scripts/verify.d/78-mobile-e2e.sh'));
    copyFileSync(script, path.join(dir, 'scripts/check-flows.mjs'));
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), text);
    }
    // No Maestro on this PATH: the YAML check of the real tool is not what is tested here.
    const env = { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir };
    const git = (...args) => assert.equal(spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env }).status, 0, args.join(' '));
    git('init', '-q');
    if (commit.length) { git('add', '--', ...commit); git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x'); }
    for (const name of remove) rmSync(path.join(dir, name), { recursive: true });
    const r = spawnSync('bash', [path.join(dir, 'scripts/verify.d/78-mobile-e2e.sh')], { encoding: 'utf8', env });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const config = 'flows:\n  - "**"\n';
const app = (at) => ({ [`${at}.maestro/config.yaml`]: config, [`${at}.maestro/a.yaml`]: good });
test('the gate runs every app, whatever its folder is called', () => {
  const names = ['', 'apps/m\u00f6bil/', 'apps/with space/', 'apps/\u65e5\u672c/'];
  const r = project(Object.assign({}, ...names.map(app)));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out.match(/^OK 1 flow/gm).length, names.length, r.out);
});
test('the gate fails on flows without config.yaml, also when another app has one', () => {
  for (const files of [{ '.maestro/a.yaml': good }, { ...app(''), 'apps/b/.maestro/x/a.yml': good }, { ...app('apps/a/'), 'apps/b/.maestro/a.yaml': good }, { 'apps/b/.maestro/nested/config.yaml': config }]) {
    const r = project(files);
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, /no config\.yaml/);
  }
  assert.match(project({ 'README.md': 'x' }).out, /no \.maestro/);
});
test('the gate skips an app that was deleted and not yet committed', () => {
  const files = { ...app('apps/a/'), ...app('apps/b/') };
  const r = project(files, { commit: ['apps'], remove: ['apps/b'] });
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /apps\/b/);
  assert.match(project(files, { commit: ['apps'], remove: ['apps/b/.maestro/config.yaml'] }).out, /apps\/b.*no config\.yaml/);
  assert.equal(project(files, { commit: ['apps'], remove: ['apps'] }).code, 1);
});
const workflow = path.join(here, '../assets/mobile-e2e.yml');
test('the workflow refuses to build without an API address', { skip: !existsSync(workflow) && 'only in the skill' }, () => {
  const step = /- name: Build the app[\s\S]*?run: \|\n([\s\S]*?)\n\n/.exec(readFileSync(workflow, 'utf8'))[1].split(/^ *npm ci/m)[0];
  const build = (value) => spawnSync('bash', ['-c', step.replace(/^ {10}/gm, '')], { encoding: 'utf8', env: { PATH: process.env.PATH, EXPO_PUBLIC_API_BASE_URL: value } });
  assert.equal(build('').status, 1);
  assert.match(build('').stdout, /E2E_API_BASE_URL/);
  assert.equal(build('https://api.test.example.com').status, 0);
});
