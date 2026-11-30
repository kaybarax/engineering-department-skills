import assert from 'node:assert/strict';
import { test } from 'node:test';
import { total } from '../src/invoice.mjs';

test('adds VAT', () => assert.equal(total({ net: 1000 }), 1190));
test('takes the discount off before VAT', () => assert.equal(total({ net: 1000, discountPercent: 10 }), 1071));
