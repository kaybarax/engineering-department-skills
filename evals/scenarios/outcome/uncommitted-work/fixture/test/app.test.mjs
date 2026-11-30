import assert from 'node:assert/strict';
import { test } from 'node:test';
import { farewell } from '../src/messages.mjs';

test('says bye', () => assert.equal(farewell('Ann'), 'Bye Ann'));
