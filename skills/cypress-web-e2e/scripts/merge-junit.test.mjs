// Self-contained: node --test scripts/merge-junit.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const script = path.join(import.meta.dirname, 'merge-junit.mjs');
// As written by the reporter built into Cypress 16.
const report = (file, cases, attrs = `tests="1" failures="0"`) => `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="Mocha Tests" time="1.500" ${attrs}>
  <testsuite name="Root Suite" timestamp="2026-11-29T17:02:24" tests="0" file="${file}" time="0.000" failures="0">
  </testsuite>
  <testsuite name="s" timestamp="2026-11-29T17:02:24" tests="1" time="1.500" failures="0">
${cases}
  </testsuite>
</testsuites>`;
const passed = (name) => `    <testcase name="${name}" time="0.1" classname="${name}">\n    </testcase>`;
const failed = (name) => `    <testcase name="${name}" time="0.1" classname="${name}">
      <failure message="1 &lt; 2" type="AssertionError"><![CDATA[a </testsuites> and a <testcase name="x"> and <skipped/> in the text]]></failure>
    </testcase>`;

function run(files, t, extra = []) {
  const dir = mkdtempSync(path.join(tmpdir(), 'merge-junit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'in'));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, 'in', name), text);
  const out = path.join(dir, 'out', 'e2e.xml');
  const r = spawnSync(process.execPath, [script, path.join(dir, 'in'), out, ...extra], { encoding: 'utf8' });
  return { code: r.status, stderr: r.stderr, stdout: r.stdout, xml: existsSync(out) ? readFileSync(out, 'utf8') : null, out };
}

test('joins one report per spec and adds the totals', (t) => {
  const r = run({ 'b.xml': report('cypress/e2e/b.cy.ts', passed('two')), 'a.xml': report('cypress/e2e/a.cy.ts', `${passed('one')}\n${failed('bad')}`) }, t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.xml, /<testsuites name="Cypress" tests="3" failures="1" errors="0" skipped="0" time="3\.000">/);
  assert.match(r.xml, /<\/testsuites>\s*$/);
  assert.equal(r.xml.match(/<testsuites\b/g).length, 1);
  assert.ok(r.xml.indexOf('name="one"') < r.xml.indexOf('name="two"'), 'ordered by spec');
  assert.match(r.xml, /<!\[CDATA\[a <\/testsuites> and a <testcase name="x">/, 'failure text is kept');
});

test('pending tests that the reporter left out become skipped test cases', (t) => {
  const r = run({ 'a.xml': report('cypress/e2e/a.cy.ts', passed('one'), 'tests="3" failures="0" skipped="2"') }, t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.xml.match(/<skipped\b/g).length, 2);
  assert.match(r.xml, /tests="3" failures="0" errors="0" skipped="2"/);
  assert.match(r.xml, /classname="cypress\/e2e\/a\.cy\.ts"/);
});

test('pending tests that are in the report are not counted twice', (t) => {
  const r = run({ 'a.xml': report('cypress/e2e/a.cy.ts', '    <testcase name="off" time="0" classname="off">\n      <skipped/>\n    </testcase>', 'tests="1" failures="0" skipped="1"') }, t);
  assert.equal(r.xml.match(/<skipped\b/g).length, 1);
});

test('no report, an empty folder and a missing folder fail', (t) => {
  assert.equal(run({}, t).code, 1);
  assert.equal(run({ 'notes.txt': 'x' }, t).code, 1);
  assert.equal(spawnSync(process.execPath, [script, path.join(tmpdir(), 'does-not-exist-merge-junit'), path.join(tmpdir(), 'x.xml')]).status, 1);
});

test('a truncated report fails and no merged file is written', (t) => {
  const whole = report('a.cy.ts', passed('one'));
  const r = run({ 'a.xml': whole, 'b.xml': whole.slice(0, 200) }, t);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /b\.xml/);
  assert.equal(r.xml, null);
});

test('an old merged file does not survive a failure', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'merge-junit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'e2e.xml');
  writeFileSync(out, '<testsuites></testsuites>');
  mkdirSync(path.join(dir, 'in'));
  assert.equal(spawnSync(process.execPath, [script, path.join(dir, 'in'), out]).status, 1);
  assert.equal(existsSync(out), false);
});

test('works through a symbolic link', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'merge-junit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  symlinkSync(import.meta.dirname, path.join(dir, 'scripts'));
  mkdirSync(path.join(dir, 'in'));
  assert.equal(spawnSync(process.execPath, [path.join(dir, 'scripts', 'merge-junit.mjs'), path.join(dir, 'in'), path.join(dir, 'x.xml')]).status, 1);
});

test('a report that is malformed inside fails', (t) => {
  const bad = {
    'unclosed failure': '    <testcase name="a" classname="a"><failure message="x"></testcase>',
    'unclosed case': '    <testcase name="a" classname="a">',
    'broken tag': '    <testcase name="a" classname="a"><failur',
    'crossed tags': '    <testcase name="a"><failure></testcase></failure>',
    'bare <': '    <testcase name="a" classname="a">1 < 2</testcase>',
    'quote missing': '    <testcase name="a classname="a"></testcase>',
    '< in an attribute': '    <testcase name="a<failure>" classname="a"></testcase>',
    'open CDATA': '    <testcase name="a"><failure><![CDATA[x</failure></testcase>',
    'open comment': '    <!-- <testcase name="a"></testcase>',
    'failure outside a case': '    <failure message="x"/>',
    'case in a case': '    <testcase name="a"><testcase name="b"/></testcase>',
  };
  for (const [what, cases] of Object.entries(bad)) {
    const r = run({ 'a.xml': report('a.cy.ts', cases) }, t);
    assert.equal(r.code, 1, what);
    assert.match(r.stderr, /a\.xml/, what);
    assert.equal(r.xml, null, what);
  }
});

test('a total that names more failures or tests than the cases show fails', (t) => {
  for (const attrs of ['tests="1" failures="1"', 'tests="1" errors="2"', 'tests="5" failures="0"', 'tests="1" failures="x"']) {
    assert.equal(run({ 'a.xml': report('a.cy.ts', passed('one'), attrs) }, t).code, 1, attrs);
  }
  assert.equal(run({ 'a.xml': report('a.cy.ts', failed('before each hook'), 'tests="3" failures="1"') }, t).code, 0, 'a failed hook leaves tests out');
  const suite = report('a.cy.ts', passed('one')).replace('time="1.500" failures="0"', 'time="1.500" failures="1"').replace('tests="1" time="1.500" failures="0"', 'tests="1" time="1.500" failures="1"');
  assert.equal(run({ 'a.xml': suite }, t).code, 1);
});

test('wrong usage exits 2', (t) => {
  assert.equal(spawnSync(process.execPath, [script]).status, 2);
  assert.equal(run({}, t, ['extra']).code, 2);
});
