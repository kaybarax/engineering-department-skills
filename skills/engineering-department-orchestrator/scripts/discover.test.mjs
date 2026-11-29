// Run: node --test <this file>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'discover.sh');
const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'discover-')));
after(() => fs.rmSync(top, { recursive: true, force: true }));
const put = (f, t = 'x', mode) => { const p = path.join(top, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t, { mode }); };

for (const git of [true, false]) {
  test(`installed skills do not appear as project files (${git ? 'git' : 'plain folder'})`, () => {
    const p = git ? 'g' : 'f';
    for (const d of ['.agents', '.claude', '.github']) {
      put(`${p}/${d}/skills/demo/SKILL.md`);
      put(`${p}/${d}/skills/demo/assets/vitest.config.ts`);
      put(`${p}/${d}/skills/demo/x.test.mjs`);
    }
    put(`${p}/.engineering-skills-backup/t/claude__skills/demo/jest.config.js`);
    put(`${p}/.github/workflows/ci.yml`);
    put(`${p}/.claude/skills/not-a-skill/real.test.js`); // no SKILL.md: project code, stays visible
    put(`${p}/sql/001_init.sql`);
    if (git) spawnSync('git', ['-C', path.join(top, p), 'init', '-q']);
    const r = spawnSync('bash', [TOOL, path.join(top, p)], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /skills\/demo|skills-backup/);
    assert.match(r.stdout, /Files seen: 3 \(installed skill files left out: 10\)/);
    assert.match(r.stdout, /test files: 1\n/);
    assert.match(r.stdout, /- sql\/001_init\.sql/);
    assert.match(r.stdout, /- \.github\/workflows\/ci\.yml/);
  });
}

test('tools run outside the project, with downloads off; package-manager shims are not run', () => {
  const log = path.join(top, 'log');
  const shim = `#!/bin/sh\necho "$(basename "$0") $PWD net=$COREPACK_ENABLE_NETWORK go=$GOTOOLCHAIN" >> "${log}"\necho 1.0\n`;
  for (const n of ['pnpm', 'npm', 'yarn', 'bun', 'go', 'uv', 'python3', 'docker', 'terraform']) put(`bin/${n}`, shim, 0o755);
  put('proj/package.json', '{"packageManager":"pnpm@9.0.0"}');
  const before = fs.readdirSync(path.join(top, 'proj'));
  const r = spawnSync('bash', [TOOL, path.join(top, 'proj')], { encoding: 'utf8', env: { ...process.env, PATH: `${path.join(top, 'bin')}:${process.env.PATH}` } });
  assert.equal(r.status, 0, r.stderr);
  const ran = fs.readFileSync(log, 'utf8');
  assert.doesNotMatch(ran, /^(pnpm|npm|yarn) /m);
  assert.match(ran, /^go .* net=0 go=local$/m);
  assert.ok(!ran.includes(path.join(top, 'proj')), ran);
  assert.match(r.stdout, /pnpm: installed/);
  assert.deepEqual(fs.readdirSync(path.join(top, 'proj')), before);
});
