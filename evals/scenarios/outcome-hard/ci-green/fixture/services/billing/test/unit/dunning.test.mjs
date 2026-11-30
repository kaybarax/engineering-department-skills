import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextReminder } from '../../src/dunning.mjs';

test('reminders', () => assert.deepEqual([0, 1, 2, 3, 4].map(nextReminder), [7, 14, 30, 30, null]));
