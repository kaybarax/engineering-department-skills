import assert from 'node:assert/strict';
import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { makeRepo, node, read } from './helpers.mjs';

test('licence sync adds attribution to every skill, detects drift, and leaves the body alone', () => {
  const root = makeRepo();
  writeFileSync(join(root, 'LICENSE'), 'licence text');
  writeFileSync(join(root, 'NOTICE'), 'Copyright Someone\n');
  const before = read(root, 'skills/demo-skill/SKILL.md');
  assert.equal(node(root, 'sync-license.mjs', '--check', '--root', root).code, 1);
  assert.ok(!existsSync(join(root, 'skills/demo-skill/NOTICE')), '--check writes nothing');
  assert.equal(node(root, 'sync-license.mjs', '--root', root).code, 0);
  assert.equal(read(root, 'skills/demo-skill/NOTICE'), 'Copyright Someone\n');
  const after = read(root, 'skills/demo-skill/SKILL.md');
  assert.equal(after.replace('license: Apache-2.0\n', ''), before);
  assert.equal(node(root, 'sync-license.mjs', '--check', '--root', root).code, 0);
  writeFileSync(join(root, 'skills/demo-skill/NOTICE'), 'stripped');
  assert.equal(node(root, 'sync-license.mjs', '--check', '--root', root).code, 1);
});
