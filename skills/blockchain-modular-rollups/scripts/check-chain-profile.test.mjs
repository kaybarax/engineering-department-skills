import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { validate, probe } from './check-chain-profile.mjs';

const A = `0x${'1'.repeat(40)}`; const s = (value) => ({ value, source: 'https://docs.example/x' });
const profile = () => ({ chainId: 10, stack: 'op-stack', proofType: 'fault', daLayer: 'ethereum-blobs', operatedByUs: true, rpcEnv: ['R1', 'R2'], settlement: { chainId: 1, rpcEnv: 'L1' }, limits: { maxHeadAgeSeconds: 30, maxSafeLagSeconds: 600, maxFinalizedLagSeconds: 2400 }, settlementContracts: [{ name: 'portal', address: A, source: 'https://docs.example/x' }], funded: [{ name: 'batcher', address: A, minWei: '100' }], security: { forcedInclusionSeconds: s(43200), upgradeDelaySeconds: s(0), withdrawalDelaySeconds: s(604800) } });
async function server(answer) {
  const srv = createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; const q = JSON.parse(b); res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: answer(q.method, q.params) })); });
  srv.listen(0, '127.0.0.1'); await once(srv, 'listening');
  return { url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() };
}
const hex = (n) => (typeof n === 'number' ? `0x${n.toString(16)}` : n);
async function run(o = {}) {
  const v = { chain: 10, head: 1000, safe: 900, fin: 500, code: '0x60', bal: '0x64', ...o };
  const l2 = await server((m, p) => (m === 'eth_chainId' ? hex(v.chain) : { timestamp: hex({ latest: v.head, safe: v.safe, finalized: v.fin }[p[0]]) }));
  const l2b = await server((m, p) => (m === 'eth_chainId' ? hex(v.chain) : { timestamp: hex({ latest: v.head, safe: v.safe, finalized: v.fin }[p[0]]) }));
  const l1 = await server((m) => ({ eth_chainId: '0x1', eth_getCode: v.code, eth_getBalance: v.bal })[m]);
  try { return (await probe(profile(), { R1: l2.url, R2: v.same ? v.same(l2.url) : l2b.url, L1: l1.url, ...o.env }, 1005)).e; } finally { l2.close(); l2b.close(); l1.close(); }
}
test('static validation', () => {
  assert.deepEqual(validate(profile()), []);
  for (const f of [(p) => { p.rpcEnv = ['R1', 'R1']; }, (p) => { p.settlementContracts = []; }, (p) => { p.settlementContracts[0].address = `0x${'0'.repeat(40)}`; }, (p) => { delete p.security.upgradeDelaySeconds; }, (p) => { p.security.withdrawalDelaySeconds.source = ''; }, (p) => { p.funded = []; }, (p) => { p.daLayer = 'x'; }]) { const p = profile(); f(p); assert.equal(validate(p).length, 1); }
});
test('healthy chain passes; each fault is reported', async () => {
  assert.deepEqual(await run(), []);
  for (const [o, re] of [[{ chain: 11 }, /chain 11/], [{ head: 960, safe: 900 }, /old/], [{ safe: 300, fin: 200 }, /safe lag/], [{ safe: 900, fin: 950 }, /out of order/], [{ code: '0x' }, /not a contract/], [{ bal: '0x63' }, /balance/], [{ env: { R2: '' } }, /R2: not set/]]) {
    const e = await run(o); assert.ok(e.length > 0 && e.some((x) => re.test(x)), `${re} in ${e}`);
  }
});

// Regression tests for review findings.
test('two variables that name one endpoint are not two endpoints', async () => {
  for (const same of [(u) => u, (u) => `${u}/`, (u) => u.replace('http://', 'HTTP://'), (u) => `${u}/v3/other-key`, (u) => u.replace('http://', 'http://user:pw@')]) {
    const e = await run({ same }); assert.ok(e.some((x) => /same endpoint/.test(x)), `${same} in ${e}`);
  }
});
test('missing or future timestamps are faults, not zero lag', async () => {
  for (const o of [{ head: undefined }, { safe: undefined }, { fin: 'x' }]) assert.ok((await run(o)).some((x) => /no timestamp/.test(x)), JSON.stringify(o));
  assert.ok((await run({ head: 5000, safe: 4900, fin: 4500 })).some((x) => /future/.test(x)));
});
test('operatedByUs must be a boolean; numbers must be numbers', () => {
  for (const f of [(p) => { p.operatedByUs = undefined; }, (p) => { p.operatedByUs = 'false'; }, (p) => { p.limits.maxHeadAgeSeconds = Infinity; }, (p) => { p.settlement.rpcEnv = 'R1'; }]) { const p = profile(); f(p); assert.ok(validate(p).length >= 1); }
});
