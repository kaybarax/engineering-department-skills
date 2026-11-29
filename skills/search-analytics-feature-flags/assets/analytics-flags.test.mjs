import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpenFeature, InMemoryProvider } from '@openfeature/server-sdk';
import { initFlags, makeGetFlag } from './openfeature.mjs';
import { filterEvent } from './privacy-filter.mjs';

const opt = { consent: { analytics: true }, subjectId: 'anon_12345' };
test('only declared properties with declared values survive', () => {
  const dropped = [];
  const out = filterEvent({ name: 'item_created', properties: { item_kind: 'note', has_due_date: true, email: 'a@b.test', userEmailAddress: 'a@b.test', position: 'a@b.test', item_kind2: 1 } }, { ...opt, onDrop: (d) => dropped.push(d) });
  assert.deepEqual(out.properties, { item_kind: 'note', has_due_date: true });
  assert.equal(dropped.length, 4);
  assert.ok(!JSON.stringify([out, dropped]).includes('a@b.test'));
});
test('no consent, unknown event, email as subject: nothing is sent', () => {
  for (const c of [undefined, {}, { analytics: 'true' }, { analytics: false }]) assert.equal(filterEvent({ name: 'item_created' }, { ...opt, consent: c }), null);
  for (const n of ['nope', 'constructor', '__proto__', undefined]) assert.equal(filterEvent({ name: n }, opt), null);
  assert.equal(filterEvent({ name: 'item_created' }, { ...opt, subjectId: 'a@b.test' }), null);
});

const registry = { flags: [{ key: 'f', type: 'boolean', default: false }] };
test('flag value comes from the provider', async () => {
  assert.equal(await initFlags({ provider: new InMemoryProvider({ f: { variants: { on: true }, defaultVariant: 'on', disabled: false } }) }), true);
  assert.equal(await makeGetFlag(registry)('f', { targetingKey: 'u' }), true);
});
const broken = (over) => ({ metadata: { name: 'x' }, rulesFromFlagValue: false, hooks: [], ...over });
for (const [name, p] of Object.entries({
  throws: broken({ resolveBooleanEvaluation: async () => { throw new Error('down'); } }),
  hangs: broken({ resolveBooleanEvaluation: () => new Promise(() => {}) }),
  'fails to start': broken({ initialize: async () => { throw new Error('no network'); }, resolveBooleanEvaluation: async () => { throw new Error('x'); } }),
})) test(`provider ${name}: default, quickly`, async () => {
  await initFlags({ provider: p, timeoutMs: 200 });
  const t = Date.now();
  assert.equal(await makeGetFlag(registry)('f', {}), false);
  assert.ok(Date.now() - t < 500);
});
test('provider start hang does not block', async () => assert.equal(await initFlags({ provider: broken({ initialize: () => new Promise(() => {}) }), timeoutMs: 100 }), false));
test('unregistered flag is an error', async () => assert.rejects(makeGetFlag(registry)('nope')));
test.after(() => OpenFeature.clearProviders());
