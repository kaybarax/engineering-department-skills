import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { symlinkSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { assertDisposable } from './destructive-guard.mjs';

const LOCAL = { APP_ENV: 'local' };
const OK = 'postgres://u:p@localhost:5432/app';

for (const APP_ENV of [undefined, '', 'production', 'staging', 'development', 'LOCAL', ' local', 'local,production', 'testing']) {
  test(`refuses APP_ENV=${JSON.stringify(APP_ENV)}`, () => assert.throws(() => assertDisposable(OK, { APP_ENV }), /APP_ENV/));
}
test('NODE_ENV does not stand in for APP_ENV', () => assert.throws(() => assertDisposable(OK, { NODE_ENV: 'test' }), /APP_ENV/));

const refused = [
  undefined, '', 'localhost', 'localhost:5432/app', 'postgres:///app', 'postgres://u:p@/app',
  'postgres://u:p@db.example.com/app',
  'postgres://u:p@localhost.example.com/app',
  'postgres://u:p@my-localhost/app',
  'postgres://u:p@localhost.:5432/app',
  'postgres://u:p@test/app',
  'postgres://u:p@test-db.example.com/app',
  'postgres://u:p@contest.example.com/app',
  'postgres://u:p@127.0.0.1.nip.io/app',
  'postgres://u:p@127.0.0.2/app',
  'postgres://u:p@0.0.0.0/app',
  'postgres://u:p@10.0.0.5/app',
  'postgres://localhost@db.example.com/app',
  'postgres://u:p@localhost@db.example.com/app',
  'postgres://localhost/app@db.example.com',
  'postgres://localhost\\@db.example.com/app',
  'postgres://localhost#@db.example.com/app',
  'postgres://u:p@%6cocalhost/app',
  'postgres://u:p@%2Fvar%2Frun%2Fpostgresql/app',
  'postgres://u:p@localhost/app?host=db.example.com',
  'postgres://u:p@localhost/app?HOSTADDR=10.0.0.5',
  'postgres://u:p@localhost/app?sslmode=disable&%68ost=db.example.com',
  'postgres://u:p@localhost/app?service=prod',
  'postgres://u:p@localhost,db.example.com/app',
  'postgres://u:p@localhost:5432,db.example.com:5432/app',
  'mongodb://localhost:27017,db.example.com:27017/app?replicaSet=rs0',
  'mongodb://db.example.com,localhost/app',
  'mongodb://localhost,/app',
  'mongodb+srv://localhost/app',
  'mongodb+srv://u:p@cluster0.example.mongodb.net/app',
  'mongodb://localhost/app?proxyHost=proxy.example.com',
  'rediss://u:p@cache.example.com:6380/0',
  'http://s3.example.com',
  'host=localhost dbname=app',
  'file:///etc/hosts',
];
for (const url of refused) test(`refuses ${url}`, () => assert.throws(() => assertDisposable(url, LOCAL)));

const allowed = [
  OK, 'postgresql://LOCALHOST/app', 'postgres://u:p%40x@127.0.0.1:5432/app?sslmode=disable', 'postgres://u@[::1]:5432/app',
  'mongodb://localhost:27017,localhost:27018/app?replicaSet=rs0', 'redis://127.0.0.1:6379/0', 'redis://:p@localhost', 'http://localhost:3900',
];
for (const url of allowed) test(`allows ${url}`, () => assertDisposable(url, { APP_ENV: 'test' }));

test('extra hosts match by exact name only', () => {
  const env = { APP_ENV: 'local', DESTRUCTIVE_ALLOWED_HOSTS: 'postgres, host.docker.internal' };
  assertDisposable('postgres://u:p@postgres:5432/app', env);
  assertDisposable('postgres://u:p@host.docker.internal/app', env);
  for (const host of ['postgres.example.com', 'my-postgres', 'postgres2']) assert.throws(() => assertDisposable(`postgres://u:p@${host}/app`, env), /allowlist/);
  assert.throws(() => assertDisposable('postgres://u:p@postgres/app', { ...env, APP_ENV: 'production' }), /APP_ENV/);
});
for (const bad of ['*', 'db.example.com', '10.0.0.5', '.', 'post*']) {
  test(`rejects allowlist entry ${bad}`, () => assert.throws(() => assertDisposable(OK, { ...LOCAL, DESTRUCTIVE_ALLOWED_HOSTS: bad }), /single-label/));
}
for (const name of ['PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE']) {
  test(`refuses when ${name} is set`, () => assert.throws(() => assertDisposable(OK, { ...LOCAL, [name]: 'x' }), /redirect/));
}
test('messages never contain the password', () => {
  for (const url of refused.filter(Boolean)) {
    try { assertDisposable(url.replace(':p@', ':hunter2@'), LOCAL); } catch (error) { assert.doesNotMatch(error.message, /hunter2/); }
  }
});

const script = fileURLToPath(new URL('./destructive-guard.mjs', import.meta.url));
const run = (args, env, file = script) => spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
const cmd = ['--', process.execPath, '-e', 'console.log("RAN"); process.exit(7)'];

test('CLI refuses without running the command', () => {
  for (const [args, env] of [
    [['--url-env', 'U', ...cmd], { U: OK }],
    [['--url-env', 'U', ...cmd], { APP_ENV: 'production', U: OK }],
    [['--url-env', 'U', ...cmd], LOCAL],
    [['--url-env', 'U', '--url-env', 'V', ...cmd], { ...LOCAL, U: OK, V: 'mongodb+srv://x.example.com/a' }],
    [cmd, { ...LOCAL, U: OK }],
    [['--force', 'x', '--url-env', 'U', ...cmd], { ...LOCAL, U: OK }],
    [['--url-env', 'U'], { ...LOCAL, U: OK }],
  ]) {
    const result = run(args, env);
    assert.equal(result.status, 78, result.stderr);
    assert.doesNotMatch(result.stdout, /RAN/);
  }
});
test('CLI runs the command and returns its exit code', () => {
  const result = run(['--url-env', 'U', ...cmd], { ...LOCAL, U: OK });
  assert.equal(result.status, 7);
  assert.match(result.stdout, /RAN/);
});
test('CLI still guards when started through a symlink', () => {
  const link = join(mkdtempSync(join(tmpdir(), 'guard-')), 'g.mjs');
  symlinkSync(script, link);
  const result = run(['--url-env', 'U', ...cmd], { U: OK }, link);
  assert.equal(result.status, 78);
});
