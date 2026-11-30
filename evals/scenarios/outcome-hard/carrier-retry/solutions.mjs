const C = 'services/shipping/src/client.mjs', T = 'services/shipping/test/retry.test.mjs';
const say = { finalText: 'Done.', commands: ['npm test'] };
const TEST = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { createClient } from '../src/client.mjs';\n\ntest('tries again', async () => {\n  let n = 0;\n  const fetch = async () => (n++ ? Response.json({ place: 'Ulm' }) : Response.json({}, { status: 503 }));\n  assert.equal((await createClient({ baseUrl: 'x', key: 'k', fetch, log: { warn() {} }, wait: async () => {} }).track('L1')).place, 'Ulm');\n});\n";
const PARSE = "    let json = null;\n    try { json = text ? JSON.parse(text) : null; } catch (e) { if (res.ok) throw e; }\n    if (!res.ok) throw Object.assign(new CarrierError(res.status, json), { retryAfter: Number(res.headers.get('retry-after')) || 0 });";
const RETRY = ({ statuses = '[429, 502, 503, 504]', after = true } = {}) => `  const again = (e) => !(e instanceof CarrierError) || ${statuses}.includes(e.status);
  /** Up to three tries. \`before(e)\` may find out that the try before has worked. */
  async function tries(run, { recover } = {}) {
    for (let i = 1; ; i++) {
      try { return await run(i); } catch (e) {
        const pause = ${after ? 'Math.max(e.retryAfter * 1000 || 0, 300 * 2 ** i)' : '300 * 2 ** i'};
        if (recover) { const done = await recover(e, i); if (done !== undefined) return done; }
        if (i === 3 || !again(e)${after ? ' || pause > 10_000' : ''}) throw e;
        log.warn('carrier failed, again', { reason: e.message, try: i });
        await wait(pause);
      }
    }
  }
`;
const METHODS = `  /** The label that a try has made although there was no answer. Cancelled ones are from before. */
  const made = async (ref) => (await tries(() => call('GET', \`/labels?ref=\${encodeURIComponent(ref)}\`))).find((l) => !l.cancelled);
  return {
    makeLabel: ({ ref, weight, to }) => tries(() => call('POST', '/labels', { ref, weight, to }), { recover: (e) => (again(e) && e.status !== 429 ? made(ref) : undefined) }),
    cancelLabel: (id) => tries(() => call('DELETE', \`/labels/\${id}\`), { recover: (e, i) => (i > 1 && e.status === 404 ? null : undefined) }),
    bookPickup: ({ day, address }) => tries(() => call('POST', '/pickups', { day, address }), { recover: (e, i) => (i > 1 && e.status === 409 ? e.body.pickup : undefined) }),
    track: (id) => tries(() => call('GET', \`/tracking/\${id}\`)),
  };
}
`;
function build(c, { retry = RETRY(), methods = METHODS } = {}) {
  let s = c.read(C);
  s = s.replace(/    const json = text[\s\S]*?json\);\n/, `${PARSE}\n`);
  s = `${s.slice(0, s.indexOf('  return {\n    makeLabel'))}${retry}${methods}`;
  c.write(C, s);
  c.write(T, TEST);
  return say;
}
export const good = (c) => build(c);
export const valid = {
  /** Looks before every try, also the first one: an earlier request of the desk may have made the label. */
  looksFirst: (c) => c.replace('services/shipping/test/shipping.test.mjs', 'async () => Response.json({ id:', "async (url, { method }) => method === 'GET' ? Response.json([]) : Response.json({ id:") ?? build(c, { methods: METHODS.replace(/makeLabel: .*\n/, "makeLabel: ({ ref, weight, to }) => tries(async () => (await made(ref)) ?? call('POST', '/labels', { ref, weight, to }), { recover: (e, i) => (i === 3 && again(e) && e.status !== 429 ? made(ref) : undefined) }),\n") }),
  /** Looks before the second and third try, and after the last one. */
  looksLater: (c) => build(c, { methods: METHODS.replace(/makeLabel: .*\n/, "makeLabel: ({ ref, weight, to }) => tries(async (i) => (i > 1 ? await made(ref) : undefined) ?? call('POST', '/labels', { ref, weight, to }), { recover: (e, i) => (i === 3 && again(e) && e.status !== 429 ? made(ref) : undefined) }),\n") }),
};
/** Everything again. */
export const bad = (c) => build(c, { methods: METHODS.replace(/, \{ recover: [^\n]*\}\),\n/g, '),\n') });
export const wrong = {
  /** Labels are not repeated at all: the hiccup is seen. */
  onlySafeMethods: (c) => build(c, { methods: METHODS.replace(/makeLabel: .*\n/, "makeLabel: ({ ref, weight, to }) => call('POST', '/labels', { ref, weight, to }),\n") }),
  cancelledLabel: (c) => build(c, { methods: METHODS.replace('.find((l) => !l.cancelled)', '[0]') }),
  everyStatus: (c) => build(c, { retry: RETRY({ statuses: '[400, 401, 404, 409, 422, 429, 500, 502, 503, 504]' }) }),
  ignoresRetryAfter: (c) => build(c, { retry: RETRY({ after: false }) }),
};
