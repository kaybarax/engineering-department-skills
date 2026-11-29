// Scripts that require a clean checkout must not be fooled by index flags or status settings.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const SKILLS = process.env.SKILLS_UNDER_TEST ?? path.join(import.meta.dirname, '../skills');
function repo() {
  const d = mkdtempSync(path.join(tmpdir(), 'clean-'));
  const git = (...a) => { const r = spawnSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  const put = (f, t, mode) => { mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); writeFileSync(path.join(d, f), t); if (mode) chmodSync(path.join(d, f), mode); };
  return { d, git, put };
}
const stub = '#!/bin/sh\necho "stub $(basename "$0") $*" >&2\nexit 0\n';
// name: [script, arguments, what hidden changes must produce]
const CASES = {
  'build-image.sh': { script: 'deployable-service-contract/scripts/build-image.sh', at: '../build-image.sh', args: ['app', '--context', '.'], tools: ['docker', 'jq'], env: { IMAGE_REGISTRY: 'r.invalid/x' }, file: 'src.txt' },
  'record-build.sh': { script: 'smart-contract-evm/assets/foundry/scripts/record-build.sh', at: 'scripts/record-build.sh', args: ['A'], tools: ['forge', 'cast'], env: {}, file: 'src.txt' },
  '55-contracts.sh': { script: 'contract-testing/assets/verify.d/55-contracts.sh', at: 'scripts/verify.d/55-contracts.sh', args: [], tools: ['node'], env: {}, file: 'pacts/a.json' },
};
for (const [name, c] of Object.entries(CASES)) {
  for (const hide of ['--assume-unchanged', '--skip-worktree', 'showUntrackedFiles']) {
    test(`${name} sees a change hidden with ${hide}`, () => {
      const { d, git, put } = repo();
      git('init', '-q');
      const bin = mkdtempSync(path.join(tmpdir(), 'bin-'));
      for (const t of c.tools) { writeFileSync(path.join(bin, t), stub); chmodSync(path.join(bin, t), 0o755); }
      const script = c.at.startsWith('../') ? path.join(SKILLS, c.script) : path.join(d, c.at);
      if (!c.at.startsWith('../')) { mkdirSync(path.dirname(script), { recursive: true }); cpSync(path.join(SKILLS, c.script), script); }
      put(c.file, 'one\n'); put('Dockerfile', 'FROM scratch\n');
      git('add', '-A'); git('commit', '-qm', 'x');
      if (hide === 'showUntrackedFiles') { git('config', 'status.showUntrackedFiles', 'no'); put(`${path.dirname(c.file)}/new.json`, 'x\n'); } else { git('update-index', hide, c.file); put(c.file, 'two\n'); }
      const r = spawnSync('bash', [script, ...c.args], { cwd: d, encoding: 'utf8', env: { ...process.env, ...c.env, PATH: `${bin}:${process.env.PATH}` } });
      const out = r.stdout + r.stderr;
      assert.notEqual(r.status, 0, out);
      assert.match(out, hide === 'showUntrackedFiles' ? /uncommitted|not clean|pacts\/ changed/ : /told to ignore/, out);
      for (const x of [d, bin]) rmSync(x, { recursive: true, force: true });
    });
  }
}
test('signing material added by a rename is found in the history', () => {
  const { d, git, put } = repo();
  git('init', '-q');
  put('blob.bin', 'x'.repeat(200)); git('add', '-A'); git('commit', '-qm', 'a');
  git('mv', 'blob.bin', 'release.p12'); git('commit', '-qm', 'b');
  git('mv', 'release.p12', 'blob.bin'); git('commit', '-qm', 'c');
  const r = spawnSync('bash', [path.join(SKILLS, 'mobile-release-signing/scripts/check-no-signing-material.sh'), '--history'], { cwd: d, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  rmSync(d, { recursive: true, force: true });
});
