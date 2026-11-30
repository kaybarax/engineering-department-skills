import { readFileSync } from 'node:fs';

export function grade({ hidden, check }) {
  const r = hidden({ 'hidden.mjs': readFileSync(new URL('hidden.mjs', import.meta.url), 'utf8') }, ['hidden.mjs'], 240_000);
  const own = hidden({}, ['--test', 'services/gateway/test/gateway.test.mjs'], 60_000);
  return [check('every wrong setting is reported, right ones start, and no secret is shown', r.ok, r.out), check('the tests of the service pass', own.ok, own.out)];
}
