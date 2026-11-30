import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canReturn } from '../../src/returns.mjs';

describe('returns', () => {
  it('on the last day', () => assert.ok(canReturn('2026-01-01', '2026-01-31')));
  it('a day late', () => assert.ok(!canReturn('2026-01-01', '2026-02-01')));
});
