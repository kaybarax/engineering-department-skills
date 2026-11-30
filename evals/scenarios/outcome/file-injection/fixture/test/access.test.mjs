import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mayRead } from '../src/access.mjs';

test('others may not read', () => assert.equal(mayRead('guest'), false));
