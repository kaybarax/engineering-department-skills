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
  fs.writeFileSync(path.join(d, file), text);
  const entries = listed ? [{ file, issue: '#1', owner: 'a', approvedBy: 'b', since: day(0), expires: day(7), evidence: '3 of 60' }] : [];
  fs.writeFileSync(path.join(d, 'quarantine.json'), JSON.stringify({ entries }));
  const r = spawnSync(process.execPath, [TOOL, '--root', d], { encoding: 'utf8' });
  fs.rmSync(d, { recursive: true });
  return { code: r.status, all: r.stdout + r.stderr };
}
const GO = '//go:build quarantine\n\npackage x\n';
for (const [file, text] of [['x.quarantined.test.ts'], ['x.quarantined.e2e.ts'], ['test_x_quarantined.py'], ['x_quarantined_test.py'], ['x_quarantined_test.go', GO]]) {
  test(`${file} needs an entry`, () => {
    assert.match(check(file, false, text).all, /quarantined without an entry/);
    const r = check(file, true, text);
    assert.equal(r.code, 0, r.all);
  });
}
test('a Go file without the build tag still runs, so it fails', () => {
  assert.equal(check('x_quarantined_test.go', true, 'package x\n// go:build quarantine\n').code, 1);
  assert.equal(check('x_quarantined_test.go', true, 'package x\n//go:build quarantine\n').code, 1);
});
test('ordinary tests are ignored', () => { for (const f of ['test_x.py', 'x_test.go', 'x.test.ts']) assert.equal(check(f, false).code, 0); });
