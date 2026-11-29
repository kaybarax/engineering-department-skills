// Writes allowed.json and denied.json for smoke-paymaster.sh: approve(spender, 1) on the allowed token, and the same
// call on another address. Copy next to paymaster-policy.ts (needs the project's viem). Nothing is signed or sent.
// Usage: node make-requests.ts <smart account> <allowed token> <allowed spender> <out-dir>      (Node 22.18+)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { concat, encodeFunctionData, isAddress, pad, parseAbi, zeroHash, type Address, type Hex } from "viem";
import { parseUserOp } from "./paymaster-policy.ts";

const [sender, token, spender, out] = process.argv.slice(2);
if (!out || ![sender, token, spender].every((a) => isAddress(a ?? ""))) {
  console.error("usage: make-requests.ts <smart account> <allowed token> <allowed spender> <out-dir>");
  process.exit(2);
}
const approve = encodeFunctionData({ abi: parseAbi(["function approve(address spender, uint256 amount)"]), args: [spender as Address, 1n] });
const request = (target: Address, nonce: Hex) => ({
  sender, nonce,
  callData: encodeFunctionData({
    abi: parseAbi(["function execute(bytes32 mode, bytes executionCalldata)"]),
    args: [zeroHash, concat([target, pad("0x00", { size: 32 }), approve])],
  }),
  callGasLimit: "0x186a0", verificationGasLimit: "0x249f0", preVerificationGas: "0xc350",
  paymasterVerificationGasLimit: "0xc350", paymasterPostOpGasLimit: "0x4e20",
  maxFeePerGas: "0xf4240", maxPriorityFeePerGas: "0x186a0", // lower than any sensible policy limit
});
mkdirSync(out, { recursive: true });
for (const [name, body] of Object.entries({
  "allowed.json": request(token as Address, "0x1"),
  "denied.json": request("0x000000000000000000000000000000000000dEaD", "0x2"),
})) {
  parseUserOp(body); // the endpoint's own parser must accept both
  writeFileSync(join(out, name), `${JSON.stringify(body, null, 2)}\n`);
}
console.log(`wrote ${join(out, "allowed.json")} and denied.json`);
