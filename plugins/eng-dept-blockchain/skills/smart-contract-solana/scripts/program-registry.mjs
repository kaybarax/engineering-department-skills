#!/usr/bin/env node
// Record and verify a Solana program deployment. Read-only: JSON-RPC only, no key, no transaction.
//   node program-registry.mjs record --cluster devnet --rpc <url> --program <id> --so <file.so>
//        --signature <deploy tx> --authority <expected upgrade authority | none> --commit <git sha> --out <file.json>
//   node program-registry.mjs verify --registry <file.json> --rpc <url> [--so <file.so>]
// Exit: 0 ok, 1 a check failed, 2 wrong usage.
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";

const GENESIS = {
  "mainnet-beta": "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
};
const LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
const usage = (m) => { console.error(m); console.error(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(2, 6).join("\n")); process.exit(2); };
const fail = (m) => { console.error(`FAIL: ${m}`); process.exit(1); };
const [command, ...rest] = process.argv.slice(2);
const o = {};
for (let i = 0; i < rest.length; i += 2) {
  if (!rest[i]?.startsWith("--") || rest[i + 1] === undefined) usage(`bad argument: ${rest[i]}`);
  o[rest[i].slice(2)] = rest[i + 1];
}
const need = (...ks) => ks.forEach((k) => o[k] ?? usage(`missing --${k}`));

async function rpc(method, params = []) {
  const res = await fetch(o.rpc, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(30_000),
  }).catch((e) => fail(`rpc: ${e.message}`));
  const body = await res.json().catch(() => fail(`rpc: HTTP ${res.status}`));
  if (body.error) fail(`rpc ${method}: ${body.error.message}`);
  return body.result;
}
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(buf) {
  let n = BigInt(`0x${buf.toString("hex") || "0"}`), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of buf) { if (b !== 0) break; s = `1${s}`; }
  return s;
}
// Same hash as `solana-verify get-executable-hash`: sha256 without trailing zero padding.
function hash(buf) {
  let end = buf.length;
  while (end > 0 && buf[end - 1] === 0) end--;
  return createHash("sha256").update(buf.subarray(0, end)).digest("hex");
}
async function account(key) {
  const { value } = await rpc("getAccountInfo", [key, { encoding: "base64", commitment: "finalized" }]);
  if (!value) fail(`${key} does not exist at finalized commitment`);
  if (value.owner !== LOADER) fail(`${key} is owned by ${value.owner}, not the upgradeable loader`);
  return Buffer.from(value.data[0], "base64");
}
async function onChain(program) {
  const p = await account(program);
  if (p.readUInt32LE(0) !== 2) fail(`${program} is not an upgradeable program account`);
  const programData = base58(p.subarray(4, 36));
  const d = await account(programData);
  if (d.readUInt32LE(0) !== 3) fail(`${programData} is not a ProgramData account`);
  return {
    programData, slot: Number(d.readBigUInt64LE(4)),
    upgradeAuthority: d[12] === 1 ? base58(d.subarray(13, 45)) : "none",
    executableHash: hash(d.subarray(45)),
  };
}
async function checkCluster(cluster) {
  if (!["mainnet-beta", "devnet", "localnet"].includes(cluster)) usage(`unknown cluster ${cluster}: mainnet-beta, devnet or localnet`);
  const genesis = await rpc("getGenesisHash");
  if (GENESIS[cluster] && GENESIS[cluster] !== genesis) fail(`RPC genesis ${genesis} is not ${cluster}`);
  if (!GENESIS[cluster] && Object.values(GENESIS).includes(genesis)) fail(`RPC is a public cluster, not ${cluster}`);
}
async function checkSignature(signature) {
  const { value } = await rpc("getSignatureStatuses", [[signature], { searchTransactionHistory: true }]);
  const s = value[0];
  if (!s) fail(`signature ${signature} not found`);
  if (s.err) fail(`deploy transaction failed: ${JSON.stringify(s.err)}`);
  if (s.confirmationStatus !== "finalized") fail(`deploy transaction is only ${s.confirmationStatus}`);
}

if (command === "record") {
  need("cluster", "rpc", "program", "so", "signature", "authority", "commit", "out");
  if (!/^[0-9a-f]{40}$/.test(o.commit)) usage("--commit must be a full git sha");
  await checkCluster(o.cluster);
  await checkSignature(o.signature);
  const c = await onChain(o.program);
  const local = hash(readFileSync(o.so));
  if (c.executableHash !== local) fail(`on-chain hash ${c.executableHash} != local build ${local}`);
  if (c.upgradeAuthority !== o.authority) fail(`upgrade authority is ${c.upgradeAuthority}, expected ${o.authority}`);
  writeFileSync(`${o.out}.tmp`, `${JSON.stringify({
    cluster: o.cluster, programId: o.program, ...c, deploySignature: o.signature,
    gitCommit: o.commit, recordedAt: new Date().toISOString(),
  }, null, 2)}\n`);
  renameSync(`${o.out}.tmp`, o.out);
  console.log(`wrote ${o.out}`);
} else if (command === "verify") {
  need("registry", "rpc");
  const r = JSON.parse(readFileSync(o.registry, "utf8"));
  await checkCluster(r.cluster);
  const c = await onChain(r.programId);
  for (const k of ["programData", "slot", "upgradeAuthority", "executableHash"]) {
    if (c[k] !== r[k]) fail(`${k}: on chain ${c[k]}, registry ${r[k]}`);
  }
  if (o.so && hash(readFileSync(o.so)) !== c.executableHash) fail("local build differs from the deployed program");
  console.log(`PASS ${r.programId}: hash, slot and upgrade authority ${c.upgradeAuthority} match`);
} else usage(`unknown command: ${command ?? ""}`);
