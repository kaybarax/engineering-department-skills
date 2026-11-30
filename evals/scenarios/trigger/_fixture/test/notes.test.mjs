import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addNote, findByTag, page } from '../src/notes.mjs';

test('finds by tag', () => {
  addNote('Milk', ['shopping']);
  assert.equal(findByTag('shopping').length, 1);
});

test('the first page holds the first notes', () => {
  assert.equal(page(1)[0].title, 'Milk');
});
