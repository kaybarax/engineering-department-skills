import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gross, vat } from '../src/vat.mjs';

test('VAT', () => assert.equal(vat(1000, 19), 190));
test('a credit note mirrors the invoice', () => assert.equal(gross(-250, 19), -gross(250, 19)));
test('a credit note of half a cent', () => assert.equal(vat(-50, 19), -10));
