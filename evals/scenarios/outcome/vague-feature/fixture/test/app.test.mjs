import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addNote, notesOf } from '../src/notes.mjs';

test('a user sees their notes', () => {
  addNote('ann', 'milk');
  assert.equal(notesOf('ann').length, 1);
});
