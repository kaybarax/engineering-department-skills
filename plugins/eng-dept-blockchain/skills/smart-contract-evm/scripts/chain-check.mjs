#!/usr/bin/env node
// Read-only chain preflight. Sends no transactions and needs no key.
// Usage: node chain-check.mjs --profile <chain-profile.json> --network <name> --rpc <url>
//          [--evm cancun] [--address name=0x..:0x<sha256 of code>[:0x<sha256 of implementation code>]]... [--read-hashes] [--json]
// An address without a hash fails. --read-hashes prints hashes instead, on networks marked testnet: true only.
// A network marked retired fails, whatever answers on the RPC.
// Exit: 0 all checks passed, 1 a check failed, 2 wrong usage.
import { readFileSync } from "node:fs";
import { makeRpc, readContract, resolveProxy } from "./lib/evm-read.mjs";

const USAGE =
  "Usage: node chain-check.mjs --profile <file> --network <name> --rpc <url> [--evm <version>] [--address name=0x..:0x<sha256>[:0x<sha256>]]... [--read-hashes] [--json]";
const die = (m) => { console.error(`${m}\n${USAGE}`); process.exit(2); };
const args = { address: [] };
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i].replace(/^--/, "");
  if (key === "help") { console.log(USAGE); process.exit(0); }
  if (key === "json" || key === "read-hashes") { args[key] = true; continue; }
  const value = process.argv[++i];
  if (!["profile", "network", "rpc", "evm", "address"].includes(key) || value === undefined) die(`bad argument: ${key}`);
  if (key === "address") args.address.push(value); else args[key] = value;
}
for (const k of ["profile", "network", "rpc"]) if (!args[k]) die(`missing --${k}`);

const profile = JSON.parse(readFileSync(args.profile, "utf8"));
const net = profile.networks.find((n) => n.name === args.network);
if (!net) die(`network ${args.network} is not in ${args.profile}: ${profile.networks.map((n) => n.name).join(", ")}`);

const results = [];
const record = (check, ok, detail) => results.push({ check, ok, detail });
const rpc = makeRpc(args.rpc);

// Initcode that executes one opcode then STOPs. eth_call without `to` runs it; nothing is deployed.
// The control program must succeed and 0xfe (INVALID) must fail, or the probe proves nothing.
// Prague adds no opcode that a contract compiled for it would need; its executable additions are the BLS12-381
// precompiles (EIP-2537). The probe adds two points at infinity with 0x0b and requires 128 bytes back.
// EIP-7702 cannot be probed without a transaction.
const PROBES = {
  shanghai: "0x5f00",
  cancun: "0x5f5f5f5e5f5c5000", // MCOPY, TLOAD
  prague: "0x608060006101006000600b61fffffa503d608014601857fe5b00",
  osaka: "0x60011e00", // CLZ
};
const NEEDS = {
  paris: [], shanghai: ["shanghai"], cancun: ["shanghai", "cancun"],
  prague: ["shanghai", "cancun", "prague"], osaka: ["shanghai", "cancun", "prague", "osaka"],
};
const runs = async (data) => {
  try { await rpc("eth_call", [{ data, gas: "0xf4240" }, "latest"]); return true; }
  catch (e) {
    if (e.rpc && /invalid opcode|undefined|not activated|bad instruction|execution reverted|opcode/i.test(e.message)) return false;
    throw e;
  }
};

if (String(profile.status ?? "").toLowerCase() === "retired" || net.retired) record("retired", false, `${net.name} is marked retired in ${args.profile}; do not build on it`);

try {
  const id = Number(BigInt(await rpc("eth_chainId")));
  record("chain id", id === net.chainId, `rpc ${id}, profile ${net.chainId}`);

  const latest = await rpc("eth_getBlockByNumber", ["latest", false]);
  const age = Math.floor(Date.now() / 1000) - Number(latest.timestamp);
  record("chain is live", age < 300 && age > -120, `latest block ${Number(latest.number)} is ${age}s old`);
  try {
    const fin = await rpc("eth_getBlockByNumber", ["finalized", false]);
    const lag = Number(latest.number) - Number(fin.number);
    record("finalized tag", lag >= 0, `finalized block ${Number(fin.number)}, ${lag} behind latest`);
  } catch (e) { record("finalized tag", false, e.message); }
  try {
    record("priority fee query", true, `eth_maxPriorityFeePerGas = ${BigInt(await rpc("eth_maxPriorityFeePerGas"))} wei (use this, never a constant)`);
  } catch (e) { record("priority fee query", false, e.message); }

  if (args.evm) {
    if (!Object.hasOwn(NEEDS, args.evm)) die(`unknown --evm ${args.evm}: ${Object.keys(NEEDS).join(", ")}`);
    const control = await runs("0x00");
    const negative = await runs("0xfe");
    if (!control || negative) record("evm probe", false, "control programs did not behave; this RPC cannot be probed");
    else for (const level of NEEDS[args.evm]) record(`evm opcodes: ${level}`, await runs(PROBES[level]), `needed for evm_version=${args.evm}`);
  }

  for (const entry of args.address) {
    const m = entry.match(/^([\w.-]+)=(0x[0-9a-fA-F]{40})(?::(0x[0-9a-fA-F]{64}))?(?::(0x[0-9a-fA-F]{64}))?$/);
    if (!m) die(`bad --address ${entry}`);
    const label = `address ${m[1]}`;
    try {
      const { code, sha256 } = await readContract(rpc, m[2]);
      const proxy = await resolveProxy(rpc, m[2], code);
      const impl = proxy.implementation ? await readContract(rpc, proxy.implementation) : null;
      const where = `${code.length / 2 - 1} bytes, sha256 ${sha256}${impl ? `; ${proxy.kind} proxy to ${proxy.implementation}, sha256 ${impl.sha256}` : ""}`;
      const differs = (want, got) => want && want.toLowerCase() !== got;
      if (differs(m[3], sha256)) record(label, false, `${where}; expected ${m[3]}`);
      else if (m[4] && !impl) record(label, false, `${where}; an implementation hash was given but no known proxy slot is set`);
      else if (impl && differs(m[4], impl.sha256)) record(label, false, `${where}; expected implementation ${m[4]}`);
      else if (m[3] && (!impl || m[4])) record(label, true, `${where} (matches)`);
      else {
        const readOnly = args["read-hashes"] === true && net.testnet === true;
        record(label, readOnly, `${where} (NOT compared${readOnly ? "" : ": pass :<sha256>, and :<sha256> of the implementation for a proxy"})`);
      }
    } catch (e) { record(label, false, e.message); }
  }
} catch (e) { record("rpc", false, e.message); }

const failed = results.filter((r) => !r.ok);
if (args.json) console.log(JSON.stringify({ network: net.name, ok: !failed.length, results }, null, 2));
else for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.check}: ${r.detail}`);
process.exit(failed.length ? 1 : 0);
