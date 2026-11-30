import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../index.mjs';

test('a failed transaction leaves nothing behind', () => {
  const db = openDb();
  db.exec('CREATE TABLE t (a)');
  assert.throws(() => db.tx(() => { db.run('INSERT INTO t VALUES (1)'); throw new Error('x'); }));
  assert.equal(db.all('SELECT * FROM t').length, 0);
});
