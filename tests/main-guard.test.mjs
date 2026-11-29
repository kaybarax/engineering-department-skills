// A script that compares import.meta.url with process.argv[1] as text does nothing, with exit 0, through a symlinked path.
// Node resolves symlinks in the one and not in the other.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const skills = fileURLToPath(new URL('../skills/', import.meta.url));
const GUARD = 'if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))';
const guarded = readdirSync(skills, { recursive: true })
  .filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs') && !f.includes('node_modules'))
  .filter((f) => /^.*\bif \(.*(process\.argv\[1\]|import\.meta\.main)/m.test(readFileSync(path.join(skills, f), 'utf8')));

test('the scripts are found', () => assert.ok(guarded.length >= 12, guarded.join('\n')));

for (const file of guarded) {
  test(`${file} runs through a symlink`, (t) => {
    const source = readFileSync(path.join(skills, file), 'utf8');
    assert.ok(source.includes(GUARD), 'use the one safe guard');
    const dir = mkdtempSync(path.join(tmpdir(), 'main-guard-'));
    try {
      symlinkSync(skills, path.join(dir, 'skills'));
      symlinkSync(path.join(skills, file), path.join(dir, 'one.mjs'));
      const run = (script, ...flags) => {
        const r = spawnSync(process.execPath, [...flags, script], { cwd: dir, input: '', encoding: 'utf8', timeout: 20_000 });
        return { code: r.status, text: r.stdout + r.stderr };
      };
      const direct = run(path.join(skills, file));
      if (/ERR_MODULE_NOT_FOUND/.test(direct.text)) return t.skip('its packages are not installed here');
      const links = [run(path.join(dir, 'skills', file)), run(path.join(dir, 'one.mjs')), run(path.join(dir, 'skills', file), '--preserve-symlinks', '--preserve-symlinks-main')];
      for (const link of links) {
        assert.equal(link.code, direct.code, link.text);
        assert.equal(link.text.replaceAll(/^ +at .*$/gm, '').length > 0, true, 'no output: it did not run');
      }
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
}
