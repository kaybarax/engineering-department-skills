#!/usr/bin/env node
// Calls the real API as each role and checks the status. Local and test systems only, because a
// broken rule would let a write through.
//   APP_ENV=test API_BASE_URL=http://localhost:4000 SMOKE_TOKEN_AUDITOR=... authz-smoke.mjs <matrix.json>
import { readFile } from 'node:fs/promises';

const [file] = process.argv.slice(2);
const { APP_ENV, API_BASE_URL } = process.env;
const stop = (message) => {
  console.error(message);
  process.exit(2);
};
if (!file || !API_BASE_URL) stop('usage: APP_ENV=test API_BASE_URL=<origin> authz-smoke.mjs <matrix.json>');
const base = new URL(API_BASE_URL);
const hosts = new Set(['localhost', '127.0.0.1', '[::1]', ...(process.env.DESTRUCTIVE_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)]);
if (!['local', 'test'].includes(APP_ENV) || !hosts.has(base.hostname)) stop(`refused: APP_ENV=${APP_ENV} host=${base.hostname}`);

const { cases } = JSON.parse(await readFile(file, 'utf8'));
if (!Array.isArray(cases) || cases.length === 0) stop('no cases');
const writes = cases.filter((c) => c.role !== 'none' && c.method !== 'GET' && [c.status].flat().includes(403));
if (!cases.some((c) => c.role === 'none' && c.status === 401) || writes.length === 0)
  stop('the matrix needs a signed-out 401 case and a forbidden write (403) case');

let failed = 0;
for (const { method, path, role, status } of cases) {
  const headers = { 'x-request-id': crypto.randomUUID() };
  if (role !== 'none') {
    const token = process.env[`SMOKE_TOKEN_${role.toUpperCase()}`];
    if (!token) stop(`SMOKE_TOKEN_${role.toUpperCase()} is not set`);
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(new URL(path, base), { method, headers, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  const ok = [status].flat().includes(response.status);
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${method} ${path} as ${role}: ${response.status}${ok ? '' : `, expected ${status}`}`);
}
console.log(`${cases.length - failed}/${cases.length} passed`);
process.exit(failed === 0 ? 0 : 1);
