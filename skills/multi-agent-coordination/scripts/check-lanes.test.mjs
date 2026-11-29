// Run: node --test <this file>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-lanes.mjs');
function overlap(shared, ...lanes) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lanes-'));
  const f = path.join(d, 'lanes.json');
  fs.writeFileSync(f, JSON.stringify({ integrator: 'i', shared, lanes: lanes.map((files, n) => ({ id: `l${n}`, owner: 'o', files, verify: 'x' })) }));
  const r = spawnSync(process.execPath, [TOOL, 'overlap', f], { encoding: 'utf8' });
  fs.rmSync(d, { recursive: true });
  return { code: r.status, all: r.stdout + r.stderr };
}
test('a shared path inside a lane, or a lane inside a shared path, is refused', () => {
  for (const [shared, files, re] of [
    ['src/shared/', 'src/', /holds the shared path src\/shared\//],
    ['src/types.ts', 'src/', /holds the shared path src\/types\.ts/],
    ['src/', 'src/a/', /owns shared path src\/a\//],
    ['src/', 'src/a.ts', /owns shared path/],
  ]) {
    const r = overlap([shared], [files]);
    assert.equal(r.code, 1, r.all);
    assert.match(r.all, re);
  }
});
test('separate lanes pass, overlapping lanes do not', () => {
  assert.equal(overlap(['package.json', 'src/shared/'], ['src/a/'], ['src/b/']).code, 0);
  assert.equal(overlap([], ['src/'], ['src/b/']).code, 1);
});
