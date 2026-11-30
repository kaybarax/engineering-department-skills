import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gatewayApp } from '../src/app.mjs';
import { loadSettings } from '../src/settings.mjs';

const env = { DATABASE_URL: 'postgres://app:app@localhost:5432/gateway', SESSION_KEY: 'x'.repeat(32), PARTNERS: JSON.stringify([{ name: 'p', url: 'https://p.example.test', apiKey: 'k'.repeat(24) }]) };

test('a partner may send messages', async () => {
  const app = gatewayApp({ settings: loadSettings(env) });
  const r = await app.handle({ method: 'POST', path: '/messages', headers: { 'X-Api-Key': 'k'.repeat(24) }, body: { a: 1 } });
  assert.equal(r.status, 202);
  assert.equal((await app.handle({ method: 'POST', path: '/messages', body: {} })).status, 401);
});
