import assert from "node:assert/strict";
import { test } from "node:test";
import { concat, encodeAbiParameters, encodeFunctionData, pad, parseAbi, toHex, zeroHash, type Address, type Hex } from "viem";
import { authorizeSponsorship, decodeCalls, maxCost, parseUserOp, reservationKey, PolicyDenied, type BudgetLedger, type Call, type Policy, type UserOp } from "./paymaster-policy.ts";

const TOKEN: Address = "0x1111111111111111111111111111111111111111";
const ROUTER: Address = "0x2222222222222222222222222222222222222222";
const EVIL: Address = "0x3333333333333333333333333333333333333333";
const EP: Address = "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108";
const DELEGATE: Address = "0x4444444444444444444444444444444444444444";
const USER: Address = "0x5555555555555555555555555555555555555555";
const erc20 = parseAbi(["function approve(address spender, uint256 amount)", "function transfer(address to, uint256 amount)"]);
const approve = (spender: Address) => encodeFunctionData({ abi: erc20, functionName: "approve", args: [spender, 1n] });
const exec = (mode: Hex, body: Hex) =>
  encodeFunctionData({ abi: parseAbi(["function execute(bytes32 mode, bytes executionCalldata)"]), args: [mode, body] });
const single = (c: Call) => exec(zeroHash, concat([c.target, pad(toHex(c.value), { size: 32 }), c.data]));
const batch = (calls: Call[]) =>
  exec(pad("0x01", { dir: "right", size: 32 }), encodeAbiParameters(
    [{ type: "tuple[]", components: [{ type: "address" }, { type: "uint256" }, { type: "bytes" }] }],
    [calls.map((c) => [c.target, c.value, c.data] as const)],
  ));
const ok: Call = { target: TOKEN, value: 0n, data: approve(ROUTER) };

class MemoryLedger implements BudgetLedger {
  users = new Map<string, bigint>();
  total = 0n;
  keys = new Set<string>();
  async reserve(r: Parameters<BudgetLedger["reserve"]>[0]) {
    if (this.keys.has(r.key)) return "ok" as const;
    const used = this.users.get(r.user) ?? 0n;
    if (used + r.cost > r.userLimit) return "user" as const;
    if (this.total + r.cost > r.globalLimit) return "global" as const;
    this.users.set(r.user, used + r.cost);
    this.total += r.cost;
    this.keys.add(r.key);
    return "ok" as const;
  }
}
const policy: Policy = {
  enabled: true, chainId: 84532, entryPoint: EP, factories: [], delegates: [DELEGATE],
  calls: [{ target: TOKEN, selector: "0x095EA7B3", argsOk: (d) => d.toLowerCase().includes(ROUTER.slice(2)) }],
  maxFeePerGas: 10n, maxCostPerOp: 10_000n, userDailyBudget: 10_000n, globalDailyBudget: 15_000n,
};
const op = (callData: Hex, over: Partial<UserOp> = {}): UserOp => ({
  sender: USER, nonce: 1n, callData, callGasLimit: 100n, verificationGasLimit: 100n, preVerificationGas: 100n,
  paymasterVerificationGasLimit: 100n, paymasterPostOpGasLimit: 100n, maxFeePerGas: 10n, maxPriorityFeePerGas: 1n, ...over,
});
let n = 100n;
// Each run is a new operation (own nonce) unless the test sets one.
const run = (o: UserOp, p: Policy = policy, ledger: BudgetLedger = new MemoryLedger(), over = {}) =>
  authorizeSponsorship(o.nonce === 1n ? { ...o, nonce: ++n } : o, { chainId: 84532, entryPoint: EP, user: "u1", sender: USER, ...over }, p, ledger);
const denied = (p: Promise<unknown>, code: string) =>
  assert.rejects(p, (e: unknown) => e instanceof PolicyDenied && e.code === code);

test("allowed single and batch calls are sponsored at the maximum cost", async () => {
  assert.equal(await run(op(single(ok))), 5_000n);
  assert.equal(await run(op(batch([ok, ok]))), maxCost(op("0x")));
  assert.deepEqual(decodeCalls(single(ok)), [ok]);
});
test("a disallowed target, selector or argument is denied, also inside a batch", async () => {
  await denied(run(op(single({ ...ok, target: EVIL }))), "PAYMASTER_TARGET_NOT_ALLOWED");
  await denied(run(op(single({ ...ok, data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [EVIL, 1n] }) }))), "PAYMASTER_TARGET_NOT_ALLOWED");
  await denied(run(op(single({ ...ok, data: approve(EVIL) }))), "PAYMASTER_TARGET_NOT_ALLOWED");
  await denied(run(op(batch([ok, { ...ok, target: EVIL }]))), "PAYMASTER_TARGET_NOT_ALLOWED");
  await denied(run(op(single({ ...ok, data: "0x" }))), "PAYMASTER_TARGET_NOT_ALLOWED");
});
test("native value, delegatecall and unknown encodings are denied", async () => {
  await denied(run(op(single({ ...ok, value: 1n }))), "PAYMASTER_VALUE_NOT_ALLOWED");
  await denied(run(op(exec(pad("0xff", { dir: "right", size: 32 }), concat([EVIL, "0x"])))), "PAYMASTER_DELEGATECALL");
  await denied(run(op(exec(pad("0x0001", { dir: "right", size: 32 }), "0x"))), "PAYMASTER_CALL_NOT_DECODABLE");
  await denied(run(op("0xdeadbeef")), "PAYMASTER_CALL_NOT_DECODABLE");
  await denied(run(op(exec(zeroHash, "0x1234"))), "PAYMASTER_CALL_NOT_DECODABLE");
  await denied(run(op(batch([]))), "PAYMASTER_CALL_NOT_DECODABLE");
});
test("kill switch, chain, EntryPoint, factory and EIP-7702 delegate are checked", async () => {
  const o = op(single(ok));
  await denied(run(o, { ...policy, enabled: false }), "PAYMASTER_DISABLED");
  await denied(run(o, policy, undefined, { chainId: 8453 }), "PAYMASTER_WRONG_CHAIN");
  await denied(run(o, policy, undefined, { entryPoint: EVIL }), "PAYMASTER_WRONG_ENTRYPOINT");
  await denied(run({ ...o, factory: EVIL }), "PAYMASTER_FACTORY_NOT_ALLOWED");
  await denied(run({ ...o, authorization: { address: EVIL, chainId: 84532 } }), "PAYMASTER_DELEGATE_NOT_ALLOWED");
  await denied(run({ ...o, authorization: { address: DELEGATE, chainId: 0 } }), "PAYMASTER_DELEGATE_NOT_ALLOWED");
  assert.equal(await run({ ...o, authorization: { address: DELEGATE, chainId: 84532 } }), 5_000n);
});
test("fee, per-operation, user and global limits hold, and a retry is not charged twice", async () => {
  const o = op(single(ok));
  await denied(run({ ...o, maxFeePerGas: 11n }), "PAYMASTER_FEE_TOO_HIGH");
  await denied(run({ ...o, callGasLimit: 601n }), "PAYMASTER_OP_TOO_EXPENSIVE");
  const ledger = new MemoryLedger();
  await run({ ...o, nonce: 2n }, policy, ledger);
  await run({ ...o, nonce: 2n }, policy, ledger);
  assert.equal(ledger.total, 5_000n);
  await run(o, policy, ledger);
  await denied(run(o, policy, ledger), "PAYMASTER_USER_BUDGET");
  await run(o, policy, ledger, { user: "u2" });
  await denied(run(o, policy, ledger, { user: "u3" }), "PAYMASTER_GLOBAL_BUDGET");
});
test("parallel requests cannot pass the budget", async () => {
  const ledger = new MemoryLedger();
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => run(op(single(ok)), policy, ledger)));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
});

// Regression tests for review findings.
test("negative, missing or non-bigint quantities are denied and never credit a budget", async () => {
  const o = op(single(ok));
  const fields = ["nonce", "callGasLimit", "verificationGasLimit", "preVerificationGas", "paymasterVerificationGasLimit", "paymasterPostOpGasLimit", "maxFeePerGas", "maxPriorityFeePerGas"] as const;
  for (const f of fields) for (const bad of [-1_000_000n, -1n, 5, "5", undefined, null, 1n << 256n]) {
    const ledger = new MemoryLedger();
    await denied(run({ ...o, nonce: 3n, [f]: bad } as UserOp, policy, ledger), "PAYMASTER_BAD_REQUEST");
    assert.equal(ledger.total, 0n);
  }
});
test("the reservation key comes from the operation, so a client cannot reuse one key for many operations", async () => {
  const o = op(single(ok), { nonce: 4n });
  const ctx = { chainId: 84532, entryPoint: EP, user: "u1", sender: USER };
  const ledger = new MemoryLedger();
  const forged = { userOpHash: zeroHash, key: "same" };
  await run(o, policy, ledger, forged);
  await run({ ...o, nonce: 5n }, policy, ledger, forged);
  assert.equal(ledger.total, 10_000n);
  await denied(run({ ...o, nonce: 6n }, policy, ledger, forged), "PAYMASTER_USER_BUDGET");
  const key = reservationKey(o, ctx);
  for (const change of [{ nonce: 9n }, { callData: batch([ok]) }, { callGasLimit: 99n }, { maxFeePerGas: 9n }, { maxPriorityFeePerGas: 2n }, { factory: DELEGATE }, { factoryData: "0x01" as Hex }, { authorization: { address: DELEGATE, chainId: 84532 } }]) assert.notEqual(reservationKey({ ...o, ...change }, ctx), key);
  for (const change of [{ user: "u2" }, { chainId: 1 }, { entryPoint: EVIL }]) assert.notEqual(reservationKey(o, { ...ctx, ...change }), key);
  assert.equal(reservationKey({ ...o, sender: USER.toUpperCase().replace("0X", "0x") as Address, callData: o.callData.toUpperCase().replace("0X", "0x") as Hex }, ctx), key, "case does not make a second key or a second charge");
});
test("sender must be the authenticated user's account", async () => {
  await denied(run(op(single(ok)), policy, undefined, { sender: EVIL }), "PAYMASTER_SENDER_NOT_ALLOWED");
  await denied(run(op(single(ok)), policy, undefined, { sender: undefined }), "PAYMASTER_BAD_REQUEST");
  await denied(run(op(single(ok)), policy, undefined, { user: "" }), "PAYMASTER_BAD_REQUEST");
});
test("an authority-granting call without an argument check is denied", async () => {
  const p: Policy = { ...policy, calls: [{ target: TOKEN, selector: "0x095ea7b3" }] };
  await denied(run(op(single(ok)), p), "PAYMASTER_TARGET_NOT_ALLOWED");
});
test("unknown ledger answers, truthy switches and malformed input deny", async () => {
  for (const answer of [undefined, "OK", "denied", true]) await denied(run(op(single(ok)), policy, { reserve: async () => answer } as unknown as BudgetLedger), "PAYMASTER_BUDGET_UNAVAILABLE");
  await denied(run(op(single(ok)), policy, { reserve: async () => { throw new Error("down"); } }), "PAYMASTER_BUDGET_UNAVAILABLE");
  await denied(run(op(single(ok)), { ...policy, enabled: "false" as unknown as boolean }), "PAYMASTER_DISABLED");
  for (const limit of ["maxFeePerGas", "maxCostPerOp", "userDailyBudget", "globalDailyBudget"] as const) for (const bad of [undefined, -1n, 5]) await denied(run(op(single(ok)), { ...policy, [limit]: bad } as Policy), "PAYMASTER_DISABLED");
  await denied(run(op(single(ok), { factory: "" as Address })), "PAYMASTER_BAD_REQUEST");
  await denied(run(op(single(ok), { authorization: null as never })), "PAYMASTER_BAD_REQUEST");
});
test("JSON requests: canonical hex quantities only", () => {
  const body = { sender: USER, nonce: "0x1", callData: single(ok), callGasLimit: "0x64", verificationGasLimit: "0x64", preVerificationGas: "0x64", paymasterVerificationGasLimit: "0x64", paymasterPostOpGasLimit: "0x64", maxFeePerGas: "0xa", maxPriorityFeePerGas: "0x1" };
  assert.deepEqual(parseUserOp(body), op(single(ok)));
  for (const bad of ["-0x1", "-1", "1", "0x", "0x01", "0X1", " 0x1", 1, null, `0x1${"0".repeat(64)}`]) assert.throws(() => parseUserOp({ ...body, callGasLimit: bad }), (e: unknown) => e instanceof PolicyDenied && e.code === "PAYMASTER_BAD_REQUEST", String(bad));
  for (const extra of [{ userOpHash: zeroHash }, { key: "x" }, { paymasterData: "0x" }]) assert.throws(() => parseUserOp({ ...body, ...extra }), PolicyDenied);
});
