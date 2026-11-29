// Every shipped workflow, put together in one project, must pass the repository's own workflow rules.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import test from 'node:test';
import { REPO, tmp } from './helpers.mjs';

const CI = join(REPO, 'skills/github-actions-ci-cd');
const GATE = join(REPO, 'skills/deployable-service-contract');
const has = (tool, flag) => !spawnSync(tool, [flag]).error;
const clean = (env = process.env) => { const e = { ...env }; delete e.NODE_TEST_CONTEXT; return e; };
// Locally a missing tool skips; in CI (where GitHub's runners have yq and bash) it must not hide a check.
const without = (tool, flag = '--version') => !has(tool, flag) && !process.env.CI && `${tool} is not installed`;

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const shipped = walk(join(REPO, 'skills')).filter((f) => /\.ya?ml$/.test(f) && /^jobs:/m.test(readFileSync(f, 'utf8')));
const name = (f) => basename(f);

function project() {
  const root = tmp('workflows-');
  mkdirSync(join(root, '.github/workflows'), { recursive: true });
  mkdirSync(join(root, '.git'));
  for (const f of shipped) copyFileSync(f, join(root, '.github/workflows', name(f)));
  return root;
}

test('shipped workflows were found and their file names do not collide', () => {
  assert.ok(shipped.length >= 18, `only ${shipped.length}`);
  assert.equal(new Set(shipped.map(name)).size, shipped.length);
});

test('every shipped workflow passes check-workflows.mjs', { skip: without('yq') }, () => {
  const r = spawnSync(process.execPath, [join(CI, 'scripts/check-workflows.mjs'), '--root', project()], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`OK: ${shipped.length} workflow`));
});

test('check-workflows.mjs rejects every unsafe variant', { skip: without('yq') }, () => {
  const r = spawnSync(process.execPath, [join(CI, 'scripts/selftest-workflows.mjs'), join(CI, 'assets/ci.yml')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('actionlint accepts every shipped workflow', { skip: !has('actionlint', '--version') && 'actionlint is not installed' }, () => {
  const r = spawnSync('actionlint', ['-no-color'], { cwd: project(), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('deploy, build and release workflows use the one gate and do not copy its rules', () => {
  const callers = shipped.filter((f) => /^(deploy-.*|build-image|release)\.yml$/.test(name(f)));
  assert.ok(callers.length >= 12);
  for (const f of callers) {
    const text = readFileSync(f, 'utf8');
    assert.match(text, /uses: \.\/\.github\/workflows\/release-gate\.yml/, name(f));
    assert.doesNotMatch(text, /check-runs|actions\/workflows\/|protection_rules|workflow_run|attestation verify|ci\.yml/, name(f));
  }
});

test('jobs that hold a web provider token do not check out or install the code they deploy', () => {
  for (const t of ['vercel', 'cloudflare']) {
    const text = readFileSync(join(REPO, `skills/${t}-web-deployment/assets/deploy-${t}.yml`), 'utf8');
    const job = (id) => text.match(new RegExp(`\\n  ${id}:\\n[\\s\\S]*?(?=\\n  [a-z]+:\\n|$)`))[0];
    assert.doesNotMatch(job('build'), /secrets\.|\n    environment:/);
    assert.doesNotMatch(job('deploy'), /ref:|pnpm install|npm ci|--no-install|npm run/);
  }
});

test('release gate accepts and refuses as specified', { skip: without('jq') }, () => {
  const r = spawnSync(process.execPath, ['--test', join(GATE, 'assets/release-gate.test.mjs')], { encoding: 'utf8', env: clean() });
  assert.equal(r.status, 0, r.stdout.slice(-3000));
  assert.ok(Number(/^# pass (\d+)$/m.exec(r.stdout)?.[1] ?? /ℹ pass (\d+)/.exec(r.stdout)?.[1]) > 50, 'gate tests did not run');
});

test('the two scanners ship the same skill-dirs.mjs', () => {
  const read = (s) => readFileSync(join(REPO, 'skills', s, 'scripts/skill-dirs.mjs'), 'utf8');
  assert.equal(read('supply-chain-security'), read('env-secrets-management'));
});
