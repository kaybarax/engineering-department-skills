// node --test scripts/migration-timeouts.test.mjs   Needs git.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./migration-timeouts.mjs', import.meta.url));
const setup = (init = true) => {
  const d = mkdtempSync(join(tmpdir(), 'mt-'));
  mkdirSync(join(d, 'drizzle'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: d, stdio: 'ignore' });
  if (init) git('init', '-q');
  return { d, git, put: (f, s) => writeFileSync(join(d, 'drizzle', f), s), read: (f) => readFileSync(join(d, 'drizzle', f), 'utf8'), run: (...a) => spawnSync(process.execPath, [script, ...a], { cwd: d, encoding: 'utf8' }) };
};

test('a new migration gets both timeouts once, a committed one is untouched', () => {
  const { git, put, read, run } = setup();
  put('0000_a.sql', 'ALTER TABLE a ADD b int;');
  git('add', '.'); git('commit', '-qm', 'x');
  put('0001_b.sql', 'ALTER TABLE a ADD c int;');
  assert.equal(run().status, 0);
  assert.equal(read('0000_a.sql'), 'ALTER TABLE a ADD b int;');
  const once = read('0001_b.sql');
  assert.match(once, /^SET LOCAL lock_timeout = '2s';\n--> statement-breakpoint\nSET LOCAL statement_timeout = '30s';\n--> statement-breakpoint\nALTER/);
  run();
  assert.equal(read('0001_b.sql'), once);
});
test('existing settings are kept, comments do not count', () => {
  const { put, read, run } = setup();
  put('0000_a.sql', "SET lock_timeout = '9s';\n-- set statement_timeout = '1s'\nSELECT 1;");
  assert.equal(run('--statement', '5min').status, 0);
  assert.match(read('0000_a.sql'), /^SET LOCAL statement_timeout = '5min';/);
  assert.ok(!read('0000_a.sql').includes('LOCAL lock_timeout'));
});
test('refuses bad durations, an empty directory and a directory outside git', () => {
  const a = setup(); a.put('0000_a.sql', 'SELECT 1;');
  assert.notEqual(a.run('--lock', "1s'; drop table a; --").status, 0);
  assert.notEqual(setup().run().status, 0);
  const b = setup(false); b.put('0000_a.sql', 'SELECT 1;');
  assert.notEqual(b.run().status, 0);
  assert.equal(b.read('0000_a.sql'), 'SELECT 1;');
});
