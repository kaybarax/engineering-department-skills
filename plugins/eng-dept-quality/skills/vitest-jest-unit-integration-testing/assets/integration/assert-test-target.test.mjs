// Run: node --test assert-test-target.test.mjs (Node 22.18+ loads the .ts file directly).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertTestTarget } from './assert-test-target.ts';

const run = (url, env = {}) => {
  const saved = { ...process.env };
  for (const key of ['APP_ENV', 'DESTRUCTIVE_ALLOWED_HOSTS', 'TEST_DATASTORE_HOSTS', 'PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE']) delete process.env[key];
  Object.assign(process.env, env);
  try { return assertTestTarget('U', url); } finally { process.env = saved; }
};
const OK = 'postgres://u:p@localhost:5432/app_test';

for (const APP_ENV of ['', 'production', 'staging', 'TEST', 'testing']) {
  test(`refuses APP_ENV=${JSON.stringify(APP_ENV)}`, () => assert.throws(() => run(OK, { APP_ENV }), /refusing: APP_ENV/));
}
test('refuses when APP_ENV is unset', () => assert.throws(() => run(OK, { NODE_ENV: 'test' }), /refusing: APP_ENV/));

const refused = [
  undefined, '', 'localhost/app_test', 'postgres:///app_test',
  'postgres://u:p@postgres/app_test', 'mongodb://mongo/app_test', 'redis://redis:6379',
  'postgres://u:p@db.example.com/app_test', 'postgres://u:p@127.0.0.1.nip.io/app_test', 'postgres://u:p@10.0.0.5/app_test',
  'postgres://localhost@db.example.com/app_test', 'postgres://u:p@localhost@db.example.com/app_test',
  'postgres://localhost\\@db.example.com/app_test', 'postgres://%6cocalhost/app_test',
  'postgres://u:p@localhost/app_test?host=db.example.com', 'postgres://u:p@localhost/app_test?%68ost=db.example.com',
  'postgres://u:p@localhost/app_test?database=app', 'postgres://u:p@localhost/app_test?service=prod', 'postgres://localhost/app_test?%zz=1',
  'postgres://localhost,db.example.com/app_test', 'mongodb://localhost,db.example.com/app_test', 'mongodb+srv://localhost/app_test',
  'postgres://localhost/app', 'postgres://localhost/contest', 'mongodb://localhost',
];
for (const url of refused) test(`refuses ${url}`, () => assert.throws(() => run(url, { APP_ENV: 'test' }), /^Error: refusing/));

for (const url of [OK, 'postgresql://u@[::1]/app_test?sslmode=disable', 'mongodb://localhost:1,127.0.0.1:2/app_test?replicaSet=rs0', 'redis://localhost:6379/1']) {
  test(`allows ${url}`, () => assert.equal(run(url, { APP_ENV: 'local' }), url));
}
test('extra hosts come from DESTRUCTIVE_ALLOWED_HOSTS only, by exact single-label name', () => {
  const url = 'postgres://u:p@postgres/app_test';
  assert.equal(run(url, { APP_ENV: 'test', DESTRUCTIVE_ALLOWED_HOSTS: 'mongo, postgres' }), url);
  assert.throws(() => run(url, { APP_ENV: 'test', TEST_DATASTORE_HOSTS: 'postgres' }), /allowlist/);
  for (const bad of ['db.example.com', '*', '10.0.0.5']) assert.throws(() => run(OK, { APP_ENV: 'test', DESTRUCTIVE_ALLOWED_HOSTS: bad }), /single-label/);
});
test('refuses redirecting environment', () => assert.throws(() => run(OK, { APP_ENV: 'test', PGSERVICE: 'prod' }), /redirect/));
test('messages never contain the password', () => {
  for (const url of refused.filter(Boolean)) {
    try { run(url.replace(':p@', ':hunter2@'), { APP_ENV: 'test' }); } catch (error) { assert.doesNotMatch(error.message, /hunter2/); }
  }
});
