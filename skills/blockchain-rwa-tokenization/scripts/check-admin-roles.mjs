#!/usr/bin/env node
// Rebuild who holds each role from chain events and compare with the expected holders. Read-only.
// Usage: RPC_URL_<chainId>=https://... node check-admin-roles.mjs expected-roles.json   (or EVM_RPC_URL)
// Common:        {model, chainId, token, deployer, fromBlock, pendingOwner?, proxyAdmin?, proxyAdminOwner?}
// AccessControl: {model:"accesscontrol", ..., roles:{"0x<role id>":{name, holders:[]}}, owner?, pendingDefaultAdmin?}
//                AccessControlDefaultAdminRules also answers owner() with the default admin: set owner too.
// ERC-3643:      {model:"erc3643", ..., owner, agents:[]}        token, identity registry
// Ownable:       {model:"ownable", ..., owner}                   compliance, trusted issuers, proxy admin, beacon
// fromBlock must be the deployment block or earlier. Run it for every privileged contract, with that contract's
// address as `token`. An expectation that is left out means: nobody may hold it.
// NOT checked: custom permission functions, multisig owners, proxies with non-standard slots (T-REX's own proxies
// take their implementation from an authority contract: check that contract with the ownable model).
import { readFileSync } from 'node:fs';

const T = {
  granted: '0x2f8788117e7eff1d82e926ec794901d17c78024a50270940304540a733656f0d',
  revoked: '0xf6391f5c32d9c69d2a47ea670b442974b53935d1edc7fd64eb21e047a839171b',
  agentAdded: '0xf68e73cec97f2d70aa641fb26e87a4383686e2efacb648f2165aeb02ac562ec5',
  agentRemoved: '0xed9c8ad8d5a0a66898ea49d2956929c93ae2e8bd50281b2ed897c5d1a6737e0b',
};
const SEL = { hasRole: '0x91d14854', isAgent: '0x1ffbb064', owner: '0x8da5cb5b', pendingOwner: '0xe30c3978', pendingDefaultAdmin: '0xcf6eefb7' };
// EIP-1967 admin, and keccak256("org.zeppelinos.proxy.admin") of older OpenZeppelin proxies.
const ADMIN_SLOTS = ['0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103', '0x10d6a54a4754c8869d6886b5f5d7fbfa5b4522237ea5c60d11bc4e7a1ff9390b'];
const COMMON = ['model', 'chainId', 'token', 'deployer', 'fromBlock', 'pendingOwner', 'proxyAdmin', 'proxyAdminOwner'];
const MODELS = { accesscontrol: ['roles', 'owner', 'pendingDefaultAdmin'], erc3643: ['owner', 'agents'], ownable: ['owner'] };
const cfg = JSON.parse(readFileSync(process.argv[2] ?? '/dev/stdin', 'utf8'));
const url = process.env[`RPC_URL_${cfg.chainId}`] || process.env.EVM_RPC_URL;
const fails = [];
const pad = (a) => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const addr = (w) => `0x${w.slice(-40)}`.toLowerCase();
async function rpc(method, params) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(30_000) });
  const body = await res.json();
  if (body.error || body.result === undefined) throw new Error(`${method}: ${body.error?.message ?? res.status}`);
  return body.result;
}
const call = (data, to = cfg.token) => rpc('eth_call', [{ to, data }, 'finalized']);
/** Address, or null when the function does not exist (revert, empty answer) or returns zero. Other errors stop the check. */
async function readAddress(data, to) {
  let out;
  try { out = await call(data, to); } catch (e) { if (/revert|invalid ?opcode/i.test(e.message)) return null; throw e; }
  if (out === '0x') return null;
  if (!/^0x0{24}[0-9a-f]{40}/i.test(out)) throw new Error(`${data} did not return an address: ${out}`);
  const a = `0x${out.slice(26, 66)}`.toLowerCase();
  return /^0x0+$/.test(a) ? null : a;
}
async function logs(topics) {
  const end = Number((await rpc('eth_getBlockByNumber', ['finalized', false])).number);
  if (!Number.isSafeInteger(end) || end < cfg.fromBlock) throw new Error('fromBlock is not finalized');
  const step = Number(process.env.LOG_STEP ?? 5000);
  if (!Number.isSafeInteger(step) || step <= 0) throw new Error('LOG_STEP must be a positive integer');
  const all = [];
  for (let b = cfg.fromBlock; b <= end; b += step) {
    all.push(...await rpc('eth_getLogs', [{ address: cfg.token, topics: [topics], fromBlock: `0x${b.toString(16)}`, toBlock: `0x${Math.min(b + step - 1, end).toString(16)}` }]));
  }
  return all.sort((a, b) => Number(a.blockNumber) - Number(b.blockNumber) || Number(a.logIndex) - Number(b.logIndex));
}
function compare(label, actual, expected) {
  const want = new Set(expected.map((x) => x.toLowerCase()));
  for (const a of actual) if (!want.has(a)) fails.push(`${label}: unexpected holder ${a}`);
  for (const w of want) if (!actual.has(w)) fails.push(`${label}: expected holder ${w} is missing`);
  if (actual.has(cfg.deployer.toLowerCase())) fails.push(`${label}: deployer still holds it`);
  console.log(`${label}: ${[...actual].join(', ') || 'none'}`);
}

const isAddr = (v) => /^0x[0-9a-fA-F]{40}$/.test(v ?? '');
const usage = (m) => { console.error(m); process.exit(2); };
if (!Object.hasOwn(MODELS, cfg.model)) usage('model must be accesscontrol, erc3643 or ownable');
if (!url || !isAddr(cfg.token) || !isAddr(cfg.deployer) || !Number.isInteger(cfg.fromBlock) || !Number.isInteger(cfg.chainId)) usage('RPC_URL_<chainId> or EVM_RPC_URL, token, deployer, chainId and fromBlock are required');
for (const k of Object.keys(cfg)) if (![...COMMON, ...MODELS[cfg.model]].includes(k)) usage(`unknown key ${k} for model ${cfg.model}`);
for (const k of ['owner', 'pendingOwner', 'pendingDefaultAdmin', 'proxyAdmin', 'proxyAdminOwner']) if (cfg[k] !== undefined && !isAddr(cfg[k])) usage(`${k} is not an address`);
if (cfg.model !== 'accesscontrol' && !cfg.owner) usage('owner is required');
if (cfg.model === 'erc3643' && !(Array.isArray(cfg.agents) && cfg.agents.every(isAddr))) usage('agents must be a list of addresses');
if (cfg.model === 'accesscontrol' && !(cfg.roles && Object.entries(cfg.roles).every(([k, r]) => /^0x[0-9a-fA-F]{64}$/.test(k) && Array.isArray(r.holders) && r.holders.every(isAddr)))) usage('roles must map role ids to {name, holders}');
try {
const one = (v) => new Set(v ? [v] : []);
const expectOne = (label, actual) => compare(label, one(actual), cfg[label] ? [cfg[label]] : []);
if (Number(await rpc('eth_chainId', [])) !== cfg.chainId) { console.error('FAIL wrong chain'); process.exit(1); }
if (await rpc('eth_getCode', [cfg.token, 'latest']) === '0x') { console.error('FAIL no code at token'); process.exit(1); }
if (cfg.model === 'accesscontrol') {
  const held = new Map();
  for (const l of await logs([T.granted, T.revoked])) {
    const s = held.get(l.topics[1]) ?? new Set();
    if (l.topics[0] === T.granted) s.add(addr(l.topics[2])); else s.delete(addr(l.topics[2]));
    held.set(l.topics[1], s);
  }
  if (held.size === 0) fails.push('no role events found: wrong fromBlock, or not AccessControl');
  for (const [role, spec] of Object.entries(cfg.roles ?? {})) {
    compare(spec.name, held.get(role.toLowerCase()) ?? new Set(), spec.holders);
    for (const who of new Set([...spec.holders, cfg.deployer])) {
      const has = BigInt(await call(`${SEL.hasRole}${role.slice(2)}${pad(who)}`)) === 1n;
      if (has !== spec.holders.some((h) => h.toLowerCase() === who.toLowerCase())) fails.push(`${spec.name}: hasRole(${who}) is ${has}`);
    }
    held.delete(role.toLowerCase());
  }
  for (const [role, s] of held) if (s.size) fails.push(`role ${role} is not in the expected list but is held by ${[...s].join(', ')}`);
} else if (cfg.model === 'erc3643') {
  const agents = new Set();
  for (const l of await logs([T.agentAdded, T.agentRemoved])) if (l.topics[0] === T.agentAdded) agents.add(addr(l.topics[1])); else agents.delete(addr(l.topics[1]));
  compare('agents', agents, cfg.agents);
  for (const who of new Set([...cfg.agents, cfg.deployer])) {
    const has = BigInt(await call(`${SEL.isAgent}${pad(who)}`)) === 1n;
    if (has !== cfg.agents.some((h) => h.toLowerCase() === who.toLowerCase())) fails.push(`isAgent(${who}) is ${has}`);
  }
} else if ((await logs([T.granted, T.revoked, T.agentAdded, T.agentRemoved])).length) fails.push('contract also emits role or agent events: use accesscontrol or erc3643');
// Checked for every model: a role list says nothing when an owner or a proxy admin can replace the code.
const owner = await readAddress(SEL.owner);
if (cfg.owner && !owner) fails.push('owner is not readable or is zero');
expectOne('owner', owner);
expectOne('pendingOwner', await readAddress(SEL.pendingOwner));
expectOne('pendingDefaultAdmin', await readAddress(SEL.pendingDefaultAdmin));
const slots = new Set();
for (const s of ADMIN_SLOTS) { const w = await rpc('eth_getStorageAt', [cfg.token, s, 'finalized']); if (BigInt(w) !== 0n) slots.add(addr(w)); }
compare('proxyAdmin', slots, cfg.proxyAdmin ? [cfg.proxyAdmin] : []);
const adminOwners = new Set();
for (const s of slots) { const o = await readAddress(SEL.owner, s); if (o) adminOwners.add(o); }
compare('proxyAdminOwner', adminOwners, cfg.proxyAdminOwner ? [cfg.proxyAdminOwner] : []);
const privileged = [cfg.owner, cfg.proxyAdminOwner, ...(cfg.agents ?? []), ...Object.values(cfg.roles ?? {}).flatMap((r) => r.holders)].filter(Boolean);
for (const a of new Set(privileged.map((x) => x.toLowerCase()))) {
  const code = await rpc('eth_getCode', [a, 'latest']);
  if (code === '0x' || code.startsWith('0xef0100')) console.log(`WARN ${a} is an EOA: must be an approved hardware or custody signer, not a multisig`);
}
} catch (e) { fails.push(`check did not finish: ${e.message}`); }
for (const f of fails) console.error(`FAIL ${f}`);
console.log(fails.length ? 'STOP: roles differ from the approved list' : 'roles, owner, pending transfers and proxy admin match the approved list');
process.exit(fails.length ? 1 : 0);
