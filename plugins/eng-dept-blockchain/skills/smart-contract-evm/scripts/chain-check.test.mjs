import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { codeSha256, SLOTS } from "./lib/evm-read.mjs";

const SCRIPT = fileURLToPath(new URL("./chain-check.mjs", import.meta.url));
const A = `0x${"a1".repeat(20)}`; const IMPL = `0x${"b2".repeat(20)}`;
const hex = (n) => `0x${n.toString(16)}`;
const H = codeSha256("0x6001"); const HI = codeSha256("0x6002");
const dir = mkdtempSync(join(tmpdir(), "chain-check-"));

async function run(args, { chain = {}, net = {}, profile = {} } = {}) {
  const file = join(dir, "p.json");
  writeFileSync(file, JSON.stringify({ profile: "t", networks: [{ name: "n", chainId: 10, testnet: false, ...net }], ...profile }));
  const now = Math.floor(Date.now() / 1000);
  const st = { head: now, broken: [], slots: {}, code: { [A]: "0x6001", [IMPL]: "0x6002" }, ...chain };
  const srv = createServer(async (req, res) => {
    let b = ""; for await (const c of req) b += c;
    const { method, params: p } = JSON.parse(b);
    const out = {
      eth_chainId: () => "0xa", eth_maxPriorityFeePerGas: () => "0x1",
      eth_getBlockByNumber: () => ({ number: p[0] === "latest" ? "0x64" : "0x60", timestamp: hex(st.head) }),
      eth_getCode: () => st.code[p[0].toLowerCase()] ?? "0x", eth_getStorageAt: () => st.slots[p[1]] ?? hex(0).padEnd(66, "0"),
      eth_call: () => (p[0].data === "0xfe" || st.broken.some((x) => p[0].data.includes(x)) ? null : "0x"),
    }[method]();
    res.end(JSON.stringify(out === null ? { jsonrpc: "2.0", id: 1, error: { message: "invalid opcode" } } : { jsonrpc: "2.0", id: 1, result: out }));
  });
  srv.listen(0, "127.0.0.1"); await once(srv, "listening");
  try {
    return await new Promise((r) => execFile(process.execPath, [SCRIPT, "--profile", file, "--network", "n", "--rpc", `http://127.0.0.1:${srv.address().port}`, ...args], (e, out, err) => r({ code: e?.code ?? 0, out: out + err })));
  } finally { srv.close(); }
}

test("healthy chain with a compared address passes", async () => {
  const r = await run(["--evm", "prague", "--address", `c=${A}:${H}`]); assert.equal(r.code, 0, r.out);
  assert.equal((await run(["--address", `c=${A}:${H.toUpperCase().replace("0X", "0x")}`])).code, 0, "hash case");
});
test("an uncompared hash fails; reading it on a testnet needs a flag and is refused on production", async () => {
  const r = await run(["--address", `c=${A}`]); assert.equal(r.code, 1); assert.match(r.out, /FAIL +address c: .*NOT compared/);
  assert.equal((await run(["--address", `c=${A}`, "--read-hashes"], { net: { testnet: true } })).code, 0);
  for (const testnet of [false, undefined, "true"]) assert.equal((await run(["--address", `c=${A}`, "--read-hashes"], { net: { testnet } })).code, 1, String(testnet));
});
test("wrong code, empty account, delegated account and unpinned implementation fail", async () => {
  for (const code of ["0x6003", "0x", `0xef0100${"11".repeat(20)}`]) assert.equal((await run(["--address", `c=${A}:${H}`], { chain: { code: { [A]: code } } })).code, 1, code);
  const chain = { slots: { [SLOTS["oz-legacy"]]: `0x${IMPL.slice(2).padStart(64, "0")}` } };
  assert.match((await run(["--address", `c=${A}:${H}`], { chain })).out, /FAIL .*oz-legacy proxy/);
  assert.equal((await run(["--address", `c=${A}:${H}:${HI}`], { chain })).code, 0);
  assert.equal((await run(["--address", `c=${A}:${H}:${H}`], { chain })).code, 1);
  assert.equal((await run(["--address", `c=${A}:${H}:${HI}`])).code, 1, "an implementation hash without a proxy");
});
test("prague has its own probe and osaka includes it", async () => {
  for (const evm of ["prague", "osaka"]) {
    const r = await run(["--evm", evm], { chain: { broken: ["600b61ffff"] } }); assert.equal(r.code, 1); assert.match(r.out, /FAIL +evm.*prague/);
  }
  assert.equal((await run(["--evm", "cancun"], { chain: { broken: ["600b61ffff"] } })).code, 0);
  assert.equal((await run(["--evm", "toString"])).code, 2);
});
test("a retired chain is refused even when a node answers", async () => {
  for (const o of [{ profile: { status: "retired" } }, { net: { retired: true } }, { profile: { status: "Retired" } }]) {
    const r = await run([], o); assert.equal(r.code, 1); assert.match(r.out, /FAIL +retired/);
  }
});
test("a stale or future head fails", async () => {
  const now = Math.floor(Date.now() / 1000);
  for (const head of [now - 4000, now + 4000]) assert.equal((await run([], { chain: { head } })).code, 1);
});
