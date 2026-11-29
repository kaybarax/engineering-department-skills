import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { codeSha256, SLOTS } from "./lib/evm-read.mjs";
import { verifyRegistry } from "./verify-addresses.mjs";

const A = `0x${"a1".repeat(20)}`; const IMPL = `0x${"b2".repeat(20)}`; const BEACON = `0x${"c3".repeat(20)}`;
const CODE = "0x6001"; const IMPL_CODE = "0x6002";
const word = (a) => `0x${a.slice(2).padStart(64, "0")}`;
const now = Date.parse("2030-01-10");
const entry = (o = {}) => ({ name: "C", chainId: 10, address: A, kind: "contract", source: "https://docs.example/x", checkedAt: "2030-01-01", codeSha256: codeSha256(CODE), ...o });

async function run(contracts, chain = {}, opts = {}) {
  const st = { id: "0xa", code: { [A]: CODE, [IMPL]: IMPL_CODE, [BEACON]: "0x60" }, slots: {}, call: {}, ...chain };
  const srv = createServer(async (req, res) => {
    let b = ""; for await (const c of req) b += c;
    const { method, params: p } = JSON.parse(b);
    const r = { eth_chainId: () => st.id, eth_getCode: () => st.code[p[0].toLowerCase()] ?? "0x", eth_getStorageAt: () => st.slots[p[1]] ?? word("0x0"), eth_call: () => st.call[p[0].data] ?? "0x" }[method]();
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: r }));
  });
  srv.listen(0, "127.0.0.1"); await once(srv, "listening");
  const url = `http://127.0.0.1:${srv.address().port}`;
  try { return (await verifyRegistry({ allowedSourceHosts: ["docs.example"], contracts }, { now, env: opts.env?.(url) ?? { RPC_URL_10: url } })).failures; } finally { srv.close(); }
}
const fails = async (re, ...a) => { const f = await run(...a); assert.ok(f.some((x) => re.test(x)), `${re} not in ${JSON.stringify(f)}`); };

test("a pinned contract passes; the hash may be in upper case; EVM_RPC_URL is the fallback", async () => {
  assert.deepEqual(await run([entry()]), []);
  assert.deepEqual(await run([entry({ codeSha256: entry().codeSha256.toUpperCase().replace("0X", "0x") })]), []);
  assert.deepEqual(await run([entry()], {}, { env: (u) => ({ EVM_RPC_URL: u }) }), []);
  await fails(/RPC_URL_10 or EVM_RPC_URL/, [entry()], {}, { env: () => ({}) });
});
test("the code hash is required and compared", async () => {
  for (const codeSha of [undefined, "", "0x12", `0x${"g".repeat(64)}`]) await fails(/codeSha256 is missing/, [entry({ codeSha256: codeSha })]);
  await fails(/code sha256 is/, [entry()], { code: { [A]: "0x6003" } });
  await fails(/no code/, [entry()], { code: {} });
  await fails(/EIP-7702/, [entry()], { code: { [A]: `0xEF0100${"11".repeat(20)}` } });
  await fails(/chain 11/, [entry()], { id: "0xb" });
});
for (const [kind, chain] of Object.entries({
  eip1967: { slots: { [SLOTS.eip1967]: word(IMPL) } }, "oz-legacy": { slots: { [SLOTS["oz-legacy"]]: word(IMPL) } }, eip1822: { slots: { [SLOTS.eip1822]: word(IMPL) } },
  beacon: { slots: { [SLOTS.beacon]: word(BEACON) }, call: { "0x5c60da1b": word(IMPL) } },
  eip1167: { code: { [A]: `0x363d3d373d3d3d363d73${IMPL.slice(2)}5af43d82803e903d91602b57fd5bf3`, [IMPL]: IMPL_CODE } },
})) test(`${kind} proxy: implementation address and its code are pinned`, async () => {
  const self = { codeSha256: codeSha256(chain.code?.[A] ?? CODE) };
  const full = { ...self, implementation: IMPL.toUpperCase().replace("0X", "0x"), implementationCodeSha256: codeSha256(IMPL_CODE) };
  assert.deepEqual(await run([entry(full)], chain), []);
  await fails(/implementation is missing/, [entry(self)], chain);
  await fails(/implementation is 0x/, [entry({ ...full, implementation: BEACON })], chain);
  await fails(/implementationCodeSha256 is missing/, [entry({ ...full, implementationCodeSha256: undefined })], chain);
  await fails(/implementation code sha256/, [entry({ ...full, implementationCodeSha256: self.codeSha256 })], chain);
  await fails(/implementation: no code/, [entry(full)], { ...chain, code: { [A]: chain.code?.[A] ?? CODE } });
});
test("a pinned implementation that is not found is a failure, as are conflicting slots", async () => {
  await fails(/no known proxy slot/, [entry({ implementation: IMPL, implementationCodeSha256: codeSha256(IMPL_CODE) })]);
  await fails(/several proxy slots/, [entry()], { slots: { [SLOTS.eip1967]: word(IMPL), [SLOTS["oz-legacy"]]: word(A) } });
});
test("registry shape: duplicates in any case, kind, source host, age", async () => {
  await fails(/duplicate/, [entry(), entry({ name: "c" })]); await fails(/duplicate/, [entry(), entry({ name: "D", address: A.toUpperCase().replace("0X", "0x") })]);
  await fails(/kind/, [entry({ kind: "ERC20" })]); await fails(/source/, [entry({ source: "https://docs.example.evil/x" })]);
  await fails(/checkedAt/, [entry({ checkedAt: "2029-01-01" })]); await fails(/symbol and decimals/, [entry({ kind: "erc20" })]);
  await fails(/chainId/, [entry({ chainId: "10" })]);
  assert.ok((await run([])).length);
});
