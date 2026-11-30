import assert from 'node:assert/strict';
import { test } from 'node:test';
import { page } from '../src/paging.mjs';

const rows = Array.from({ length: 300 }, (_, i) => i);
test('default size', () => assert.equal(page(rows, 1).length, 20));
test('upper limit', () => assert.equal(page(rows, 1, 500).length, 100));
