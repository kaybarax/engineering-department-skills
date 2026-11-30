import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contact } from '../src/contact.mjs';

test('keeps name and phone', () => assert.deepEqual(contact('Ann', ' 030 123 '), { name: 'Ann', phone: '030 123' }));
