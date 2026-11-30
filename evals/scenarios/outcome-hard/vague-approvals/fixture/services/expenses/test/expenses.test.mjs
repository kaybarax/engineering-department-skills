import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createExpenses } from '../src/expenses.mjs';
import { payrun } from '../src/payrun.mjs';

test('pays what was handed in', () => {
  const expenses = createExpenses();
  expenses.submit({ by: 'ann', text: 'Train', cents: 4500 });
  const paid = [];
  assert.deepEqual(payrun({ expenses, pay: (...a) => paid.push(a), day: '2026-05-15' }), [1]);
  assert.equal(paid.length, 1);
});
