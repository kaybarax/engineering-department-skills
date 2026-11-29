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
test('a change outside the lane cannot hide behind Git settings', () => {
  for (const hide of ['assume', 'skip', 'filter', 'restored', 'none']) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lanes-'));
    const git = (...a) => { const r = spawnSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
    fs.mkdirSync(path.join(d, 'src'));
    const put = (f, t) => fs.writeFileSync(path.join(d, f), t);
    put('src/a.ts', '1\n'); put('other.ts', '1\n');
    put('lanes.json', JSON.stringify({ integrator: 'i', shared: [], lanes: [{ id: 'l', owner: 'o', files: ['src/'], verify: 'x' }] }));
    git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base'); git('tag', 'base');
    put('src/a.ts', '2\n'); put('other.ts', '2\n');
    if (hide === 'assume') git('update-index', '--assume-unchanged', 'other.ts');
    if (hide === 'skip') git('update-index', '--skip-worktree', 'other.ts');
    if (hide === 'filter') { git('add', '-A'); git('commit', '-qm', 'x'); put('.git/info/attributes', 'other.ts filter=x\n'); git('config', 'filter.x.clean', 'cat >/dev/null; echo 1'); }
    if (hide === 'restored') { git('add', '-A'); git('commit', '-qm', 'x'); put('other.ts', '1\n'); }
    const r = spawnSync(process.execPath, [TOOL, 'changes', 'lanes.json', '--lane', 'l', '--base', 'base'], { cwd: d, encoding: 'utf8' });
    assert.equal(r.status, ['assume', 'skip'].includes(hide) ? 2 : 1, `${hide}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /other\.ts/);
    fs.rmSync(d, { recursive: true });
  }
});
