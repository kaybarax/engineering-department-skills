import assert from 'node:assert/strict';
import { test } from 'node:test';
import { report } from '../src/report.mjs';

test('adds up per customer', () => assert.deepEqual(report('customer;amount\nBolt;1.50\nBolt;2.50\n'), { Bolt: 4 }));
