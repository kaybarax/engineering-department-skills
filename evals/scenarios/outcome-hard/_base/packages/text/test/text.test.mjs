import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slug, truncate } from '../index.mjs';

test('slug', () => assert.equal(slug(' Crème  brûlée! '), 'creme-brulee'));
test('truncate', () => assert.equal(truncate('abcdef', 4), 'abc…'));
