import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError, createApp } from '../index.mjs';

test('routes, params and errors', async () => {
  const app = createApp()
    .route('GET', '/a/:id', ({ params }) => ({ status: 200, body: { id: params.id } }))
    .route('GET', '/no', () => { throw new HttpError(403, 'forbidden'); });
  assert.deepEqual((await app.handle({ path: '/a/7' })).body, { id: '7' });
  assert.equal((await app.handle({ path: '/no' })).status, 403);
  assert.equal((await app.handle({ path: '/x' })).status, 404);
});
