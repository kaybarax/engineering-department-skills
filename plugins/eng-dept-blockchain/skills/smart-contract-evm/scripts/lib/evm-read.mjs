// Read-only helpers shared by chain-check.mjs and verify-addresses.mjs. No dependencies, no key.
import { createHash } from "node:crypto";

export const SLOTS = Object.freeze({
  eip1967: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc",
  beacon: "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50",
  // keccak256("org.zeppelinos.proxy.implementation"): OpenZeppelin before EIP-1967, still used by USDC.
  "oz-legacy": "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3",
  eip1822: "0xc5f16f0fcc639fa48a6947836d9850f504798523bf8c9a3a87d5876cf622bcf7",
});

export function makeRpc(url, timeoutMs = 20_000) {
  return async (method, params = []) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await res.json().catch(() => ({ error: { message: `HTTP ${res.status}, not JSON` } }));
    if (body.error) throw Object.assign(new Error(`${method}: ${body.error.message}`), { rpc: true });
    if (body.result === undefined || body.result === null) throw new Error(`${method}: no result`);
    return body.result;
  };
}

export const codeSha256 = (code) => `0x${createHash("sha256").update(Buffer.from(code.slice(2), "hex")).digest("hex")}`;

/** Runtime code of a contract. An empty account or an EIP-7702 delegated account is not one. */
export async function readContract(rpc, address) {
  const code = (await rpc("eth_getCode", [address, "latest"])).toLowerCase();
  if (!/^0x([0-9a-f]{2})*$/.test(code)) throw new Error("eth_getCode returned no bytes");
  if (code === "0x") throw new Error("no code at address");
  if (code.startsWith("0xef0100")) throw new Error("EIP-7702 delegated account, not a contract");
  return { code, sha256: codeSha256(code) };
}

const toAddress = (word) => {
  if (!/^0x[0-9a-f]{64}$/i.test(word ?? "")) throw new Error(`expected a 32-byte word, got ${word}`);
  const v = BigInt(word);
  if (v === 0n) return null;
  if (v >> 160n) throw new Error("proxy slot does not hold an address");
  return `0x${v.toString(16).padStart(40, "0")}`;
};

/**
 * {kind, implementation} for the proxy patterns below, {kind: "none"} when none of them matches.
 * "none" does not prove there is no proxy: a custom proxy keeps its target somewhere else.
 */
export async function resolveProxy(rpc, address, code) {
  const minimal = code.match(/^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3/);
  if (minimal) return { kind: "eip1167", implementation: `0x${minimal[1]}` };
  const found = [];
  for (const [kind, slot] of Object.entries(SLOTS)) {
    const target = toAddress(await rpc("eth_getStorageAt", [address, slot, "latest"]));
    if (!target) continue;
    const implementation = kind === "beacon" ? toAddress(await rpc("eth_call", [{ to: target, data: "0x5c60da1b" }, "latest"])) : target;
    if (!implementation) throw new Error(`${kind} proxy has no implementation`);
    found.push({ kind, implementation });
  }
  if (found.length > 1 && new Set(found.map((f) => f.implementation)).size > 1) throw new Error(`several proxy slots are set: ${found.map((f) => f.kind).join(", ")}`);
  return found[0] ?? { kind: "none", implementation: null };
}
