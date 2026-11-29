import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { findLogCalls } from './find-log-calls.mjs';

const script = fileURLToPath(new URL('./find-log-calls.mjs', import.meta.url));

for (const [call, ...names] of [
  ["console.log('login', password)", 'password'],
  ["logger.info('starting with key ' + API_KEY)", 'API_KEY'],
  ['logger.info(`key ${API_KEY} set`)', 'API_KEY'],
  ['log.debug(`a ${`b ${user.accessToken}`} c`)', 'accessToken'],
  ["console.error(\n  'failed',\n  err.response.data,\n)", 'response'],
  ['this.logger?.warn({ user, sessionId })', 'sessionId'],
  ['req.log.info({ headers: req.headers })', 'headers', 'req'],
  ["console.table([fn('a)', \"b'\"), pwd])", 'pwd'],
  ['console.log(/* text */ config) // note', 'config'],
  ['logger().info(process.env)', 'env'],
  ['auditLog.info(clientSecret)', 'clientSecret'],
  ['Logger.log(otpCode)', 'otpCode'],
]) {
  test(`finds ${call}`, () => assert.deepEqual(findLogCalls(call).map((c) => c.names), [names]));
}

for (const call of ["console.log('password reset sent', { userId })", 'logger.info(`token ok`) ; use(password)', "log.info('x', { tokenCount, cacheKey, passwordChangedAt }) // password", 'dialog.open(password)', 'Math.log(secret)']) {
  test(`does not report ${call}`, () => assert.deepEqual(findLogCalls(call).flatMap((c) => c.names), []));
}

test('reads every JavaScript and TypeScript file of a repository, also through a symlink, and prints no text of the call', () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'find-log-calls-')));
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir });
    const files = ['a.js', 'b.jsx', 'c.ts', 'd.tsx', 'e.mjs', 'f.cjs', 'g.mts', 'h.cts'];
    for (const f of files) writeFileSync(path.join(dir, f), "\n\nconsole.log('LEAK', password);\n");
    writeFileSync(path.join(dir, 'i.txt'), 'console.log(password)');
    symlinkSync(path.dirname(script), path.join(dir, 'scripts'));
    const r = spawnSync(process.execPath, ['scripts/find-log-calls.mjs'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    for (const f of files) assert.ok(r.stdout.includes(`${f}:3: password`), f);
    assert.match(r.stdout, /8 log call\(s\) in 8 file\(s\), 8 to look at/);
    assert.ok(!r.stdout.includes('LEAK'));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('no source file is an error, not a clean result', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'find-log-calls-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir });
    assert.equal(spawnSync(process.execPath, [script], { cwd: dir }).status, 2);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
