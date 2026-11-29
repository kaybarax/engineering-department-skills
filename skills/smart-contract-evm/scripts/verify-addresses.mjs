#!/usr/bin/env node
// Check every contract address in a registry against a live chain. Read-only; needs Node 22+.
// Usage: RPC_URL_8453=https://... node verify-addresses.mjs registry.json [--max-age-days 90]
//        (EVM_RPC_URL is used for a chain without its own RPC_URL_<chainId>; the chain id is checked either way)
// Registry: {"allowedSourceHosts":["developers.circle.com"],"contracts":[{name,chainId,address,source,checkedAt,
//   kind:"erc20"|"contract",codeSha256,symbol?,decimals?,implementation?,implementationCodeSha256?}]}
// codeSha256 is the sha256 of the runtime code, as chain-check.mjs prints it. The last two are required for a proxy.
// It fails on a missing hash and prints what the chain has; a person compares that with the owner's release or
// audit report before pinning it. It does not check the EIP-55 checksum, cannot tell whether `source` was really
// read, and does not recognise custom proxies (see resolveProxy).
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeRpc, readContract, resolveProxy } from "./lib/evm-read.mjs";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

function decodeString(hex) {
  const buf = Buffer.from(hex.slice(2), "hex");
  if (buf.length === 32) return buf.toString("utf8").replace(/\0+$/, ""); // legacy bytes32 symbol
  if (buf.length < 64) return "";
  return buf.subarray(64, 64 + Number(BigInt(`0x${buf.subarray(32, 64).toString("hex")}`))).toString("utf8");
}

export async function verifyRegistry(registry, { env = process.env, now = Date.now(), maxAgeDays = 90 } = {}) {
  const failures = [];
  const report = [];
  const contracts = registry.contracts ?? [];
  const hosts = registry.allowedSourceHosts ?? [];
  if (!Number.isFinite(maxAgeDays) || maxAgeDays <= 0) failures.push("max age must be a positive number of days");
  if (contracts.length === 0) failures.push("registry has no contracts");
  if (hosts.length === 0) failures.push("allowedSourceHosts is empty");
  const seen = new Set();
  for (const c of contracts) {
    const label = `${c.name}@${c.chainId}`;
    const fail = (m) => failures.push(`${label}: ${m}`);
    if (!Number.isSafeInteger(c.chainId) || c.chainId <= 0) { fail("chainId must be a positive integer"); continue; }
    if (!c.name || !ADDRESS.test(c.address ?? "") || /^0x0{40}$/.test(c.address)) { fail("bad name or address"); continue; }
    for (const k of [label.toLowerCase(), `${c.address.toLowerCase()}@${c.chainId}`]) { if (seen.has(k)) fail("duplicate entry"); seen.add(k); }
    if (!["erc20", "contract"].includes(c.kind)) fail("kind must be erc20 or contract");
    let src;
    try { src = new URL(c.source); } catch { /* reported below */ }
    if (src?.protocol !== "https:" || !hosts.includes(src.hostname)) fail(`source is not https on an allowed host: ${c.source}`);
    const age = (now - Date.parse(c.checkedAt)) / 86_400_000;
    if (!(age >= -1 && age <= maxAgeDays)) fail(`checkedAt missing, in the future or older than ${maxAgeDays} days: ${c.checkedAt}`);
    const url = env[`RPC_URL_${c.chainId}`] || env.EVM_RPC_URL;
    if (!url) { fail(`RPC_URL_${c.chainId} or EVM_RPC_URL is not set`); continue; }
    const rpc = makeRpc(url);
    // A hash that is absent or malformed is a failure, never "nothing to compare".
    const compare = (what, field, actual) => {
      if (!HASH.test(c[field] ?? "")) fail(`${field} is missing; the chain has ${actual}. Compare it with the owner's release before pinning`);
      else if (!same(c[field], actual)) fail(`${what} sha256 is ${actual}, pinned ${c[field]}`);
    };
    try {
      const id = Number(await rpc("eth_chainId"));
      if (id !== c.chainId) { fail(`RPC answers for chain ${id}`); continue; }
      const { code, sha256 } = await readContract(rpc, c.address);
      compare("code", "codeSha256", sha256);
      const proxy = await resolveProxy(rpc, c.address, code);
      if (proxy.implementation) {
        if (!ADDRESS.test(c.implementation ?? "")) fail(`implementation is missing; this is an ${proxy.kind} proxy to ${proxy.implementation}`);
        else if (!same(c.implementation, proxy.implementation)) fail(`implementation is ${proxy.implementation}, pinned ${c.implementation}`);
        const impl = await readContract(rpc, proxy.implementation).catch((e) => { throw new Error(`implementation: ${e.message}`); });
        compare("implementation code", "implementationCodeSha256", impl.sha256);
      } else if (c.implementation || c.implementationCodeSha256) fail("an implementation is pinned but no known proxy slot is set");
      let token = "";
      if (c.kind === "erc20") {
        if (!c.symbol || !Number.isInteger(c.decimals)) { fail("erc20 entry needs symbol and decimals"); continue; }
        const call = (data) => rpc("eth_call", [{ to: c.address, data }, "latest"]);
        const symbol = decodeString(await call("0x95d89b41"));
        const decimals = Number(await call("0x313ce567"));
        if (symbol !== c.symbol) fail(`symbol is ${JSON.stringify(symbol)}`);
        if (decimals !== c.decimals) fail(`decimals is ${decimals}`);
        token = ` ${symbol}/${decimals}`;
      }
      report.push(`${label} ${c.address} code=${sha256} proxy=${proxy.kind}${proxy.implementation ? `->${proxy.implementation}` : ""}${token}`);
    } catch (e) { fail(e.message); }
  }
  return { failures, report };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [file, flag, days, ...extra] = process.argv.slice(2);
  if (!file || extra.length || (flag !== undefined && flag !== "--max-age-days")) { console.error("usage: verify-addresses.mjs registry.json [--max-age-days N]"); process.exit(2); }
  const opts = flag ? { maxAgeDays: Number(days) } : {};
  const { failures, report } = await verifyRegistry(JSON.parse(readFileSync(file, "utf8")), opts);
  for (const r of report) console.log(`READ ${r}`);
  for (const f of failures) console.error(`FAIL ${f}`);
  console.log(`${report.length} read, ${failures.length} failure(s)`);
  process.exit(failures.length ? 1 : 0);
}
