// Run: node --test <this file>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-quarantine.mjs');
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
function check(file, listed, text = '') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'quarantine-'));
  spawnSync('git', ['-C', d, 'init', '-q']);
  fs.mkdirSync(path.dirname(path.join(d, file)), { recursive: true });
  fs.writeFileSync(path.join(d, file), text);
  const entries = listed ? [{ file, issue: '#1', owner: 'a', approvedBy: 'b', since: day(0), expires: day(7), evidence: '3 of 60' }] : [];
  fs.writeFileSync(path.join(d, 'quarantine.json'), JSON.stringify({ entries }));
  const r = spawnSync(process.execPath, [TOOL, '--root', d], { encoding: 'utf8' });
  fs.rmSync(d, { recursive: true });
  return { code: r.status, all: r.stdout + r.stderr };
}
const GO = '//go:build quarantine\n\npackage x\n';
for (const [file, text] of [['x.quarantined.test.ts'], ['x.quarantined.e2e.ts'], ['cypress/e2e/x.quarantined.cy.ts'], ['test_x_quarantined.py'], ['x_quarantined_test.py'], ['x_quarantined_test.go', GO]]) {
  test(`${file} needs an entry`, () => {
    assert.match(check(file, false, text).all, /quarantined without an entry/);
    const r = check(file, true, text);
    assert.equal(r.code, 0, r.all);
  });
}
const flow = (tags) => `appId: com.example\n${tags}name: x\n---\n- launchApp\n- inputText: 'tags: [quarantine]'\n`;
const SPELLINGS = ['tags:\n  - quarantine\n', 'tags:\n- smoke\n- "quarantine" # why\n', "tags: [smoke, 'quarantine']\n", 'tags : [quarantine]\n', '"tags": [quarantine]\n', "'tags' : ['quarantine']\n", 'tags: [\n  a,\n  quarantine ]\n',
  'tags:\n  [quarantine]\n', 'tags: ["quar\\x61ntine"]\n', 'tags:\n  - >-\n    quarantine\n', 'tags:\n- a\n# why\n\n- quarantine\n', 'env: {A: "x"}\ntags: [quarantine,]\n'];
for (const tags of SPELLINGS) {
  test(`a Maestro flow with ${JSON.stringify(tags)} needs an entry`, () => {
    assert.match(check('app/.maestro/pay.yaml', false, flow(tags)).all, /pay\.yaml: quarantined without an entry/);
    const r = check('app/.maestro/pay.yaml', true, flow(tags));
    assert.equal(r.code, 0, r.all);
  });
}
test('a Maestro flow without the tag is not quarantined', () => {
  for (const tags of ['', 'tags:\n  - smoke\n', 'tags: [not-quarantine]\n']) {
    assert.equal(check('.maestro/pay.yaml', false, flow(tags)).code, 0);
    assert.match(check('.maestro/pay.yaml', true, flow(tags)).all, /no such quarantined file/);
  }
  assert.equal(check('.maestro/config.yaml', false, 'excludeTags:\n  - quarantine\n').code, 0);
});
test('a Go file without the build tag still runs, so it fails', () => {
  assert.equal(check('x_quarantined_test.go', true, 'package x\n// go:build quarantine\n').code, 1);
  assert.equal(check('x_quarantined_test.go', true, 'package x\n//go:build quarantine\n').code, 1);
});
test('ordinary tests are ignored', () => { for (const f of ['test_x.py', 'x_test.go', 'x.test.ts']) assert.equal(check(f, false).code, 0); });
test('a byte order mark, Windows line endings and a leading --- change nothing', () => {
  const text = flow('tags: [quarantine]\n');
  for (const t of [`\ufeff${text}`, text.replaceAll('\n', '\r\n'), `---\n${text}`]) assert.match(check('.maestro/pay.yaml', false, t).all, /quarantined without an entry/);
});
test('only the body has the words, so the flow is not quarantined', () => {
  assert.equal(check('.maestro/pay.yaml', false, 'appId: a.b.c\n---\n- tapOn: &x y\n- inputText: |\n    tags: [quarantine]\n').code, 0);
  assert.equal(check('.maestro/pay.yaml', false, flow('env:\n  tags: quarantine\n')).code, 0);
  assert.equal(check('.maestro/pay.yaml', false, flow('tags: [Quarantine]\n')).code, 0);
});
test('a header that cannot be read fails instead of hiding a tag', () => {
  for (const tags of ['tags: quarantine\n', 'tags: &x [quarantine]\n', 'tags: [quarantine]\ntags: [a]\n', '? tags\n: [quarantine]\n', 'tags: [quarantine\n', 'x: &a [quarantine]\ntags: *a\n']) {
    const r = check('.maestro/pay.yaml', false, flow(tags));
    assert.equal(r.code, 1, tags + r.all);
    assert.match(r.all, /pay\.yaml: (cannot read|tags must)/);
  }
});

// maestro-mobile-e2e decides with the same tag which flows its gate leaves out. Both skills work alone, so each has a copy of the reader.
const SIBLING = path.join(path.dirname(TOOL), '../../maestro-mobile-e2e/scripts/check-flows.mjs');
const inSkills = fs.existsSync(SIBLING);
test('the reader is the same as the one of maestro-mobile-e2e', { skip: !inSkills && 'the other skill is not next to this one' }, () => {
  const block = (file) => /\/\/ flow-yaml:start[\s\S]*\/\/ flow-yaml:end/.exec(fs.readFileSync(file, 'utf8'))?.[0];
  assert.ok(block(TOOL));
  assert.equal(block(TOOL), block(SIBLING));
});
test('both checks call the same flows quarantined', { skip: !inSkills && 'the other skill is not next to this one' }, () => {
  for (const [tags, expected] of [...SPELLINGS.map((t) => [t, true]), ['', false], ['tags:\n', false], ['tags: [a]\n', false], ['tags: [Quarantine]\n', false], ['env:\n  tags: quarantine\n', false]]) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'agree-'));
    const body = '---\n- assertVisible: a\n';
    fs.writeFileSync(path.join(d, 'a.yaml'), `appId: a.b.c\n${body}`);
    fs.writeFileSync(path.join(d, 'q.yaml'), `appId: a.b.c\n${tags}${body}`);
    const r = spawnSync(process.execPath, [SIBLING, d], { encoding: 'utf8' });
    fs.rmSync(d, { recursive: true });
    assert.equal(r.status, 0, tags + r.stderr);
    assert.equal(/1 quarantined/.test(r.stdout), expected, tags);
    assert.equal(/quarantined without an entry/.test(check('.maestro/q.yaml', false, `appId: a.b.c\n${tags}${body}`).all), expected, tags);
  }
});
