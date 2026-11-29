import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./check-admin-roles.mjs', import.meta.url));
const a = (x) => `0x${x.repeat(20)}`;
const TOKEN = a('11'); const DEPLOYER = a('de'); const SAFE = a('5a'); const AGENT = a('a9'); const ADMIN = a('ad');
const word = (x) => `0x${(x === null ? '0' : x.slice(2)).padStart(64, '0')}`;
const SEL = { owner: '0x8da5cb5b', pendingOwner: '0xe30c3978', pendingDefaultAdmin: '0xcf6eefb7' };
const SLOT = { admin: '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103', legacy: '0x10d6a54a4754c8869d6886b5f5d7fbfa5b4522237ea5c60d11bc4e7a1ff9390b' };
const GRANTED = '0x2f8788117e7eff1d82e926ec794901d17c78024a50270940304540a733656f0d';
const AGENT_ADDED = '0xf68e73cec97f2d70aa641fb26e87a4383686e2efacb648f2165aeb02ac562ec5';
const dir = mkdtempSync(join(tmpdir(), 'roles-'));
const ROLE0 = word(null);

async function run(cfg, chain = {}, env = (u) => ({ RPC_URL_10: u })) {
  const file = join(dir, 'e.json');
  writeFileSync(file, JSON.stringify({ model: 'ownable', chainId: 10, token: TOKEN, deployer: DEPLOYER, fromBlock: 1, owner: SAFE, ...cfg }));
  const st = { call: { [SEL.owner]: word(SAFE) }, slots: {}, logs: [], code: { [TOKEN]: '0x60', [SAFE]: '0x60', [ADMIN]: '0x60', [AGENT]: '0x60' }, down: null, ...chain };
  const srv = createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    const { method, params: p } = JSON.parse(b);
    const say = (o) => res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, ...o }));
    if (st.down === method) return say({ error: { message: 'rate limited' } });
    if (method === 'eth_call') { const k = p[0].to === TOKEN ? p[0].data : `${p[0].to}${p[0].data}`; return st.call[k] === undefined ? say({ error: { code: 3, message: 'execution reverted' } }) : say({ result: st.call[k] }); }
    return say({ result: { eth_chainId: '0xa', eth_blockNumber: '0x5', eth_getBlockByNumber: { number: '0x5' }, eth_getCode: st.code[String(p?.[0]).toLowerCase()] ?? '0x', eth_getStorageAt: st.slots[p?.[1]] ?? word(null), eth_getLogs: st.logs }[method] });
  });
  srv.listen(0, '127.0.0.1'); await once(srv, 'listening');
  try {
    return await new Promise((r) => execFile(process.execPath, [SCRIPT, file], { env: { PATH: process.env.PATH, ...env(`http://127.0.0.1:${srv.address().port}`) } }, (e, out, err) => r({ code: e?.code ?? 0, out: out + err })));
  } finally { srv.close(); }
}
const ok = async (...x) => { const r = await run(...x); assert.equal(r.code, 0, r.out); return r.out; };
const bad = async (re, ...x) => { const r = await run(...x); assert.equal(r.code, 1, r.out); assert.match(r.out, re); };

test('ownable: the approved owner passes; another owner, the deployer or a pending owner fails', async () => {
  await ok({});
  await ok({}, {}, (u) => ({ EVM_RPC_URL: u }));
  await bad(/owner: unexpected holder/, {}, { call: { [SEL.owner]: word(ADMIN) } });
  await bad(/deployer still holds/, { owner: DEPLOYER }, { call: { [SEL.owner]: word(DEPLOYER) } });
  await bad(/pendingOwner/, {}, { call: { [SEL.owner]: word(SAFE), [SEL.pendingOwner]: word(DEPLOYER) } });
  await bad(/owner is not readable/, {}, { call: {} });
  await bad(/owner is not readable/, {}, { call: { [SEL.owner]: '0x' } });
  await bad(/rate limited/, {}, { down: 'eth_call' });
});
test('ownable: role or agent events mean the model is wrong', async () => {
  for (const topic of [GRANTED, AGENT_ADDED]) await bad(/also emits/, {}, { logs: [{ topics: [topic, word(SAFE), word(SAFE)], blockNumber: '0x1', logIndex: '0x0' }] });
});
test('every model reports a proxy admin that is not in the approved list, and its owner', async () => {
  for (const slot of Object.values(SLOT)) {
    const chain = { slots: { [slot]: word(ADMIN) }, call: { [SEL.owner]: word(SAFE), [`${ADMIN}${SEL.owner}`]: word(DEPLOYER) } };
    await bad(/proxyAdmin/, {}, chain);
    await bad(/proxyAdminOwner/, { proxyAdmin: ADMIN }, chain);
    await bad(/deployer still holds/, { proxyAdmin: ADMIN, proxyAdminOwner: DEPLOYER }, chain);
    await ok({ proxyAdmin: ADMIN, proxyAdminOwner: SAFE }, { ...chain, call: { [SEL.owner]: word(SAFE), [`${ADMIN}${SEL.owner}`]: word(SAFE) } });
  }
  await bad(/proxyAdmin/, { proxyAdmin: ADMIN }, {});
});
test('accesscontrol: an owner, a pending owner or a pending default admin beside the roles is reported', async () => {
  const cfg = { model: 'accesscontrol', owner: undefined, roles: { [ROLE0]: { name: 'ADMIN', holders: [SAFE] } } };
  const call = { [`0x91d14854${ROLE0.slice(2)}${word(SAFE).slice(2)}`]: word('0x01'), [`0x91d14854${ROLE0.slice(2)}${word(DEPLOYER).slice(2)}`]: word(null) };
  const logs = [{ topics: [GRANTED, ROLE0, word(SAFE), word(DEPLOYER)], blockNumber: '0x1', logIndex: '0x0' }];
  await ok(cfg, { call, logs });
  await bad(/owner: unexpected/, cfg, { call: { ...call, [SEL.owner]: word(DEPLOYER) }, logs });
  await bad(/pendingDefaultAdmin: unexpected/, cfg, { call: { ...call, [SEL.pendingDefaultAdmin]: `${word(DEPLOYER)}${'0'.repeat(64)}` }, logs });
  assert.equal((await run({ ...cfg, model: 'AccessControl' }, { call, logs })).code, 2);
});
test('erc3643: agents and owner as before; a missing expectation is refused', async () => {
  const call = { [SEL.owner]: word(SAFE), [`0x1ffbb064${word(AGENT).slice(2)}`]: word('0x01'), [`0x1ffbb064${word(DEPLOYER).slice(2)}`]: word(null) };
  const logs = [{ topics: [AGENT_ADDED, word(AGENT)], blockNumber: '0x1', logIndex: '0x0' }];
  await ok({ model: 'erc3643', agents: [AGENT] }, { call, logs });
  await bad(/agents: unexpected/, { model: 'erc3643', agents: [] }, { call, logs });
  assert.equal((await run({ model: 'erc3643' }, { call, logs })).code, 2);
  assert.equal((await run({ owner: undefined })).code, 2); assert.equal((await run({ owner: 'safe' })).code, 2);
  assert.equal((await run({ ownr: SAFE })).code, 2, 'unknown key');
});
