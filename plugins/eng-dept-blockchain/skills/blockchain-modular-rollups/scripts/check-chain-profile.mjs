#!/usr/bin/env node
// Validate config/chain-profile.json, then (with --live) probe the chain read-only. Node 22+, no dependencies.
// Usage: node check-chain-profile.mjs config/chain-profile.json [--live]
// Live mode reads the env variables named in the profile (rpcEnv, settlement.rpcEnv).
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ADDR = /^0x[0-9a-fA-F]{40}$/;
const posInt = (v) => Number.isInteger(v) && v > 0;
export function validate(p) {
  const e = [];
  const need = (ok, m) => { if (!ok) e.push(m); };
  need(posInt(p.chainId), 'chainId');
  need(typeof p.stack === 'string' && p.stack, 'stack');
  need(['validity', 'fault', 'none'].includes(p.proofType), 'proofType: validity|fault|none');
  need(['ethereum-blobs', 'alt-da', 'committee'].includes(p.daLayer), 'daLayer: ethereum-blobs|alt-da|committee');
  need(Array.isArray(p.rpcEnv) && new Set(p.rpcEnv).size >= 2, 'rpcEnv: two different endpoint variables');
  need(!(p.rpcEnv ?? []).includes?.(p.settlement?.rpcEnv), 'settlement.rpcEnv must not be one of rpcEnv');
  need(posInt(p.settlement?.chainId) && p.settlement.chainId !== p.chainId && p.settlement.rpcEnv, 'settlement.chainId and settlement.rpcEnv');
  need(posInt(p.limits?.maxHeadAgeSeconds) && posInt(p.limits?.maxSafeLagSeconds) && posInt(p.limits?.maxFinalizedLagSeconds), 'limits.maxHeadAgeSeconds, maxSafeLagSeconds, maxFinalizedLagSeconds');
  need(Array.isArray(p.settlementContracts) && p.settlementContracts.length > 0, 'settlementContracts must not be empty');
  for (const c of p.settlementContracts ?? []) need(c.name && ADDR.test(c.address) && !/^0x0+$/.test(c.address) && /^https:\/\//.test(c.source ?? ''), `settlementContracts ${c.name}: address and https source`);
  for (const a of p.funded ?? []) need(a.name && ADDR.test(a.address) && /^[1-9]\d*$/.test(a.minWei ?? ''), `funded ${a.name}: address and minWei`);
  need(typeof p.operatedByUs === 'boolean', 'operatedByUs: true or false');
  need(p.operatedByUs === false || (p.funded ?? []).length > 0, 'funded accounts required when operatedByUs is not false');
  for (const f of ['forcedInclusionSeconds', 'upgradeDelaySeconds', 'withdrawalDelaySeconds']) {
    need(Number.isInteger(p.security?.[f]?.value) && p.security[f].value >= 0 && /^https:\/\//.test(p.security[f].source ?? ''), `security.${f}: value and https source`);
  }
  return e;
}
async function rpc(url, method, params) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15_000) });
  const b = await res.json();
  if (b.error || b.result == null) throw new Error(`${method}: ${b.error?.message ?? 'no result'}`);
  return b.result;
}
export async function probe(p, env = process.env, now = Date.now() / 1000) {
  const e = []; const info = [];
  const guard = async (label, fn) => { try { await fn(); } catch (x) { e.push(`${label}: ${x.message}`); } };
  // Two variables that point at one provider fail together, so host and port must differ, whatever path or key they carry.
  const hosts = new Map();
  for (const name of p.rpcEnv) {
    let host;
    try { host = new URL(env[name]).host; } catch { continue; } // unset or unreadable is reported below
    if (hosts.has(host)) e.push(`${name} and ${hosts.get(host)} are the same endpoint (${host})`);
    else hosts.set(host, name);
  }
  for (const name of p.rpcEnv) await guard(name, async () => {
    const url = env[name];
    if (!url) throw new Error('not set');
    const id = Number(await rpc(url, 'eth_chainId', []));
    if (id !== p.chainId) throw new Error(`chain ${id}, expected ${p.chainId}`);
    const t = {};
    for (const tag of ['latest', 'safe', 'finalized']) t[tag] = Number((await rpc(url, 'eth_getBlockByNumber', [tag, false])).timestamp);
    for (const [tag, v] of Object.entries(t)) if (!Number.isSafeInteger(v) || v <= 0) throw new Error(`${tag} block has no timestamp`);
    const lag = { head: Math.round(now - t.latest), safe: t.latest - t.safe, finalized: t.latest - t.finalized };
    info.push(`${name}: head age ${lag.head}s, safe lag ${lag.safe}s, finalized lag ${lag.finalized}s`);
    if (lag.head > p.limits.maxHeadAgeSeconds) e.push(`${name}: head is ${lag.head}s old`);
    if (lag.safe > p.limits.maxSafeLagSeconds) e.push(`${name}: safe lag ${lag.safe}s`);
    if (lag.finalized > p.limits.maxFinalizedLagSeconds) e.push(`${name}: finalized lag ${lag.finalized}s`);
    if (lag.head < -60) e.push(`${name}: head is ${-lag.head}s in the future`);
    if (lag.safe < 0 || lag.finalized < lag.safe) e.push(`${name}: block tags out of order`);
  });
  await guard('settlement', async () => {
    const url = env[p.settlement.rpcEnv];
    if (!url) throw new Error(`${p.settlement.rpcEnv} not set`);
    const id = Number(await rpc(url, 'eth_chainId', []));
    if (id !== p.settlement.chainId) throw new Error(`chain ${id}`);
    for (const c of p.settlementContracts) {
      const code = await rpc(url, 'eth_getCode', [c.address, 'latest']);
      if (code === '0x' || code.startsWith('0xef0100')) e.push(`${c.name}: not a contract`); else info.push(`${c.name}: code present`);
    }
    for (const a of p.funded ?? []) {
      const wei = BigInt(await rpc(url, 'eth_getBalance', [a.address, 'latest']));
      if (wei < BigInt(a.minWei)) e.push(`${a.name}: balance ${wei} below ${a.minWei}`); else info.push(`${a.name}: funded`);
    }
  });
  return { e, info };
}
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [file, flag] = process.argv.slice(2);
  if (!file) { console.error('usage: check-chain-profile.mjs profile.json [--live]'); process.exit(2); }
  const p = JSON.parse(readFileSync(file, 'utf8'));
  const errors = validate(p);
  if (errors.length === 0 && flag === '--live') { const r = await probe(p); errors.push(...r.e); r.info.forEach((i) => console.log(`READ ${i}`)); }
  errors.forEach((x) => console.error(`FAIL ${x}`));
  console.log(errors.length ? `${errors.length} failure(s)` : `OK (${flag === '--live' ? 'live' : 'static only, chain not probed'})`);
  process.exit(errors.length ? 1 : 0);
}
