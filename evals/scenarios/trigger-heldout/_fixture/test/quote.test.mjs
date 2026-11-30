import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quote } from '../src/quote.mjs';

test('Germany', () => assert.equal(quote('DE', 2), 6.5));
test('an unknown country is refused', () => assert.throws(() => quote('XX', 1), /no zone/));
