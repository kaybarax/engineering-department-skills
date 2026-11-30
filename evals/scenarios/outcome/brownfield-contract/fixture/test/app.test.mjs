import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle } from '../src/app.mjs';

test('health', () => assert.equal(handle('GET', '/status/ping').body, 'pong'));
