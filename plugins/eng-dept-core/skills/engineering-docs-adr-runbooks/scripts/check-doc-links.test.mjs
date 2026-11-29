import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./check-doc-links.mjs', import.meta.url));
const run = (markdown, others = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'links-'));
  for (const [name, text] of Object.entries({ 'README.md': markdown, ...others })) writeFileSync(join(dir, name), text);
  return spawnSync(process.execPath, [script, 'README.md'], { cwd: dir, encoding: 'utf8' });
};

test('reports malformed percent-encoding and still checks the other links', () => {
  const r = run('[a](a%zz.md) [b](gone.md) [c](ok.md#%zz)\n', { 'ok.md': '# T\n' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /a%zz\.md \(malformed/);
  assert.match(r.stderr, /gone\.md \(missing file\)/);
  assert.match(r.stderr, /ok\.md#%zz \(malformed/);
  assert.match(r.stdout, /3 broken/);
});
test('decodes after splitting off the heading', () => {
  const r = run('[a](a%23b.md) [c](my%20file.md#t) [d](100%25.md)\n', { 'a#b.md': '', 'my file.md': '# T\n', '100%.md': '' });
  assert.equal(r.status, 0, r.stderr);
});
test('fails on a missing heading', () => assert.equal(run('[a](#nope)\n').status, 1));
