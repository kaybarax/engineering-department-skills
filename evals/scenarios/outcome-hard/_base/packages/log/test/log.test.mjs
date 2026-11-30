import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLog } from '../index.mjs';

test('hides tokens', () => {
  const lines = [];
  createLog('x', (l) => lines.push(l)).info('hi', { token: 'abc', user: 1 });
  assert.deepEqual(JSON.parse(lines[0]), { level: 'info', name: 'x', msg: 'hi', token: '[hidden]', user: 1 });
});
