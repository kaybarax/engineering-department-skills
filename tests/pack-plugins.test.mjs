// scripts/pack-plugins.sh: archives for directories that take an upload.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, truncateSync, utimesSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { REPO, put, tmp } from './helpers.mjs';

const has = (tool) => spawnSync(tool, ['-v'], { encoding: 'utf8' }).status === 0;
const skip = has('zip') && has('unzip') ? false : 'zip or unzip is not installed';
const run = (cmd, args, o = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...o });

function fixture({ check = 'process.exit(0)' } = {}) {
  const root = tmp();
  mkdirSync(join(root, 'scripts'));
  copyFileSync(join(REPO, 'scripts/pack-plugins.sh'), join(root, 'scripts/pack-plugins.sh'));
  put(root, 'scripts/build-plugins.mjs', check);
  put(root, 'package.json', '{"version":"1.2.3"}');
  for (const p of ['demo-a', 'demo-b']) {
    put(root, `plugins/${p}/plugin.json`, '{}\n');
    put(root, `plugins/${p}/.claude-plugin/plugin.json`, '{}\n');
    put(root, `plugins/${p}/skills/s/SKILL.md`, '---\nname: s\n---\n');
    put(root, `plugins/${p}/skills/s/run it.sh`, '#!/bin/sh\n');
    chmodSync(join(root, `plugins/${p}/skills/s/run it.sh`), 0o755);
  }
  return root;
}
const pack = (root, args = []) => run('bash', [join(root, 'scripts/pack-plugins.sh'), ...args], { cwd: dirname(root) });
const names = (zip) => run('unzip', ['-Z1', zip]).stdout.trim().split('\n');
const FILES = ['.claude-plugin/plugin.json', 'plugin.json', 'skills/s/SKILL.md', 'skills/s/run it.sh'];

test('the archive lists plugin.json at its root and has the same files as the folder', { skip }, () => {
  const root = fixture();
  const r = pack(root);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(join(root, 'dist')).sort(), ['demo-a-1.2.3.zip', 'demo-b-1.2.3.zip']);
  assert.deepEqual(names(join(root, 'dist/demo-a-1.2.3.zip')), FILES);
  assert.match(run('unzip', ['-Z', join(root, 'dist/demo-a-1.2.3.zip')]).stdout, /-rwxr-xr-x .*run it\.sh/);
});

test('the same content gives the same bytes, whatever the times and modes', { skip }, () => {
  const root = fixture();
  assert.equal(pack(root).status, 0);
  const zip = join(root, 'dist/demo-a-1.2.3.zip');
  const first = readFileSync(zip);
  utimesSync(join(root, 'plugins/demo-a/plugin.json'), 1e9, 1e9);
  chmodSync(join(root, 'plugins/demo-a/plugin.json'), 0o600);
  const again = run('bash', [join(root, 'scripts/pack-plugins.sh')], { env: { ...process.env, TZ: 'Asia/Tokyo' } });
  assert.equal(again.status, 0, again.stderr);
  assert.ok(readFileSync(zip).equals(first));
});

test('system files stay out of the archive', { skip }, () => {
  const root = fixture();
  for (const f of ['.DS_Store', 'skills/Thumbs.db', 'skills/s/desktop.ini', '__MACOSX/x', 'skills/._SKILL.md']) put(root, `plugins/demo-a/${f}`, 'x');
  assert.equal(pack(root).status, 0);
  assert.deepEqual(names(join(root, 'dist/demo-a-1.2.3.zip')), FILES);
});

test('pack names and an output folder can be given', { skip }, () => {
  const root = fixture();
  const out = join(tmp(), 'out folder');
  const r = pack(root, ['--out', out, 'demo-b']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(out), ['demo-b-1.2.3.zip']);
  assert.ok(!existsSync(join(root, 'dist')));
  for (const bad of [['nope'], ['../scripts'], ['--out'], ['--what']]) assert.notEqual(pack(root, bad).status, 0, bad.join(' '));
});

test('drift, a symbolic link, a missing manifest and an oversized pack are refused', { skip }, () => {
  const cases = {
    'generated': () => fixture({ check: 'process.exit(1)' }),
    'symbolic link': () => { const r = fixture(); symlinkSync('plugin.json', join(r, 'plugins/demo-a/link')); return r; },
    'plugin\\.json': () => { const r = fixture(); run('rm', [join(r, 'plugins/demo-a/plugin.json')]); return r; },
    'bytes': () => { const r = fixture(); put(r, 'plugins/demo-a/big.bin', ''); truncateSync(join(r, 'plugins/demo-a/big.bin'), 101 * 1024 * 1024); return r; },
    'files': () => { const r = fixture(); for (let i = 0; i < 520; i += 1) put(r, `plugins/demo-a/many/${i}`, 'x'); return r; },
  };
  for (const [what, make] of Object.entries(cases)) {
    const root = make();
    const r = pack(root, ['demo-a']);
    assert.notEqual(r.status, 0, what);
    assert.match(r.stderr, new RegExp(what));
    assert.ok(!existsSync(join(root, 'dist/demo-a-1.2.3.zip')), what);
  }
});

test('the real packs can be packed', { skip }, () => {
  const out = tmp();
  const r = run('bash', [join(REPO, 'scripts/pack-plugins.sh'), '--out', out]);
  assert.equal(r.status, 0, r.stderr);
  const { version } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
  const packs = readdirSync(join(REPO, 'plugins'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.deepEqual(readdirSync(out).sort(), packs.map((p) => `${p}-${version}.zip`).sort());
  for (const p of packs) {
    const files = readdirSync(join(REPO, 'plugins', p), { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== '.DS_Store');
    const listed = names(join(out, `${p}-${version}.zip`));
    assert.equal(listed.length, files.length, p);
    assert.ok(listed.includes('plugin.json'), p);
  }
});
