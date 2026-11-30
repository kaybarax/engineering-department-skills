import assert from 'node:assert/strict';
import { test } from 'node:test';
import { items } from '../src/cli.mjs';

test('items', () => assert.equal(items.length, 2));
