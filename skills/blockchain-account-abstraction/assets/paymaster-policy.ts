// Sponsorship policy for an ERC-7579 account. Deny by default: anything it cannot decode is refused.
// Pure logic plus one port (BudgetLedger). The HTTP layer maps PolicyDenied to 403.
import {
  decodeAbiParameters, decodeFunctionData, encodeAbiParameters, isAddress, isAddressEqual, isHex, keccak256, parseAbi,
  parseAbiParameters, slice, zeroAddress, type Address, type Hex,
} from "viem";

export type DenyCode =
  | "PAYMASTER_BAD_REQUEST" | "PAYMASTER_SENDER_NOT_ALLOWED" | "PAYMASTER_BUDGET_UNAVAILABLE"
  | "PAYMASTER_DISABLED" | "PAYMASTER_WRONG_CHAIN" | "PAYMASTER_WRONG_ENTRYPOINT"
  | "PAYMASTER_CALL_NOT_DECODABLE" | "PAYMASTER_DELEGATECALL" | "PAYMASTER_TARGET_NOT_ALLOWED"
  | "PAYMASTER_VALUE_NOT_ALLOWED" | "PAYMASTER_FACTORY_NOT_ALLOWED" | "PAYMASTER_DELEGATE_NOT_ALLOWED"
  | "PAYMASTER_FEE_TOO_HIGH" | "PAYMASTER_OP_TOO_EXPENSIVE" | "PAYMASTER_USER_BUDGET" | "PAYMASTER_GLOBAL_BUDGET";

export class PolicyDenied extends Error {
  readonly code: DenyCode;
  constructor(code: DenyCode) {
    super(code);
    this.code = code;
  }
}

export interface UserOp {
  sender: Address;
  nonce: bigint;
  callData: Hex;
  callGasLimit: bigint;
  verificationGasLimit: bigint;
  preVerificationGas: bigint;
  paymasterVerificationGasLimit: bigint;
  paymasterPostOpGasLimit: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  /** "0x7702" is the ERC-4337 marker for an EIP-7702 operation; it needs an allowed `authorization`. */
  factory?: Address | "0x7702";
  factoryData?: Hex;
  /** Delegation target when the operation carries an EIP-7702 authorization. */
  authorization?: { address: Address; chainId: number };
}

export interface AllowedCall {
  target: Address;
  selector: Hex;
  /** Needed for calls that hand out authority, such as approve(spender, amount). */
  argsOk?: (data: Hex) => boolean;
}

export interface Policy {
  enabled: boolean;
  chainId: number;
  entryPoint: Address;
  calls: AllowedCall[];
  factories: Address[];
  delegates: Address[];
  maxFeePerGas: bigint;
  maxCostPerOp: bigint;
  userDailyBudget: bigint;
  globalDailyBudget: bigint;
}

export interface BudgetLedger {
  /**
   * Atomically adds `cost` to the user's and the global total for the day, or changes nothing.
   * Idempotent on `key`: the same key never counts twice. Use one SQL transaction or one Lua script;
   * read-then-write lets parallel requests overspend.
   */
  reserve(r: { key: string; user: string; cost: bigint; userLimit: bigint; globalLimit: bigint }): Promise<"ok" | "user" | "global">;
}

const accountAbi = parseAbi(["function execute(bytes32 mode, bytes executionCalldata)"]);
const batchAbi = [{ type: "tuple[]", components: [{ type: "address" }, { type: "uint256" }, { type: "bytes" }] }] as const;
export interface Call { target: Address; value: bigint; data: Hex }

/** Decodes ERC-7579 execute() for single and batch calls with the default, revert-on-failure mode. */
export function decodeCalls(callData: Hex): Call[] {
  let mode: Hex;
  let body: Hex;
  try {
    const { args } = decodeFunctionData({ abi: accountAbi, data: callData });
    [mode, body] = args;
  } catch {
    throw new PolicyDenied("PAYMASTER_CALL_NOT_DECODABLE");
  }
  const callType = slice(mode, 0, 1);
  if (callType === "0xff") throw new PolicyDenied("PAYMASTER_DELEGATECALL");
  // Remaining bytes select exec type, mode selector and payload. Only all-zero is understood here.
  if (!/^0x0+$/.test(slice(mode, 1))) throw new PolicyDenied("PAYMASTER_CALL_NOT_DECODABLE");
  try {
    if (callType === "0x00") {
      return [{
        target: slice(body, 0, 20),
        value: BigInt(slice(body, 20, 52)),
        data: body.length > 2 + 52 * 2 ? slice(body, 52) : "0x",
      }];
    }
    if (callType === "0x01") {
      const [calls] = decodeAbiParameters(batchAbi, body);
      if (calls.length === 0) throw new Error("empty batch");
      return calls.map(([target, value, data]) => ({ target, value, data }));
    }
  } catch {
    throw new PolicyDenied("PAYMASTER_CALL_NOT_DECODABLE");
  }
  throw new PolicyDenied("PAYMASTER_CALL_NOT_DECODABLE");
}

/** The most the paymaster can be charged, not an estimate. */
export function maxCost(op: UserOp): bigint {
  const gas = op.callGasLimit + op.verificationGasLimit + op.preVerificationGas
    + op.paymasterVerificationGasLimit + op.paymasterPostOpGasLimit;
  return gas * op.maxFeePerGas;
}

const QUANTITIES = [
  "nonce", "callGasLimit", "verificationGasLimit", "preVerificationGas", "paymasterVerificationGasLimit",
  "paymasterPostOpGasLimit", "maxFeePerGas", "maxPriorityFeePerGas",
] as const;
const OPTIONAL = ["factory", "factoryData", "authorization"];
const MAX_UINT256 = (1n << 256n) - 1n;
const uint = (v: unknown): v is bigint => typeof v === "bigint" && v >= 0n && v <= MAX_UINT256;
const address = (v: unknown): v is Address => typeof v === "string" && isAddress(v.toLowerCase(), { strict: false });
// These hand authority to another address, so a rule for one of them is void without argsOk.
const AUTHORITY_SELECTORS = ["0x095ea7b3", "0xa22cb465", "0x39509351", "0xd505accf"]; // approve, setApprovalForAll, increaseAllowance, permit

function requireWellFormed(op: UserOp): void {
  const ok = op && address(op.sender) && isHex(op.callData) && QUANTITIES.every((f) => uint(op[f]))
    && (op.factory === undefined || op.factory === "0x7702" || address(op.factory))
    && (op.factoryData === undefined || isHex(op.factoryData))
    && (op.authorization === undefined || (op.authorization !== null && address(op.authorization.address) && Number.isSafeInteger(op.authorization.chainId)));
  if (!ok) throw new PolicyDenied("PAYMASTER_BAD_REQUEST");
}

/** HTTP body to UserOp. Quantities are canonical 0x hex, so nothing negative or ambiguous gets in; unknown fields are refused. */
export function parseUserOp(body: unknown): UserOp {
  const bad = () => new PolicyDenied("PAYMASTER_BAD_REQUEST");
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad();
  const raw = body as Record<string, unknown>;
  const known = ["sender", "callData", ...QUANTITIES, ...OPTIONAL];
  if (Object.keys(raw).some((k) => !known.includes(k))) throw bad();
  const op: Record<string, unknown> = { ...raw };
  for (const f of QUANTITIES) {
    const v = raw[f];
    if (typeof v !== "string" || !/^0x(0|[1-9a-f][0-9a-f]{0,63})$/.test(v)) throw bad();
    op[f] = BigInt(v);
  }
  requireWellFormed(op as unknown as UserOp);
  return op as unknown as UserOp;
}

export interface SponsorContext {
  chainId: number;
  entryPoint: Address;
  /** Subject of the verified token. */
  user: string;
  /** The smart account registered for that user, looked up by the server. */
  sender: Address;
}

/**
 * Computed here from everything the paymaster will sign for, never taken from the request: a client that chooses
 * the key could get many operations for one reservation.
 */
export function reservationKey(op: UserOp, ctx: SponsorContext): Hex {
  const low = <T extends string>(v: T) => v.toLowerCase() as T;
  return keccak256(encodeAbiParameters(
    parseAbiParameters("uint256, address, string, address, uint256, bytes32, uint256[6], uint256, bytes, bytes, address, uint256"),
    [
      BigInt(ctx.chainId), low(ctx.entryPoint), ctx.user, low(op.sender), op.nonce, keccak256(low(op.callData)),
      [op.callGasLimit, op.verificationGasLimit, op.preVerificationGas, op.paymasterVerificationGasLimit, op.paymasterPostOpGasLimit, op.maxFeePerGas],
      op.maxPriorityFeePerGas, low(op.factory ?? "0x"), low(op.factoryData ?? "0x"),
      op.authorization ? low(op.authorization.address) : zeroAddress, BigInt(op.authorization?.chainId ?? 0),
    ],
  ));
}

/** Throws PolicyDenied, or reserves budget and returns the reserved amount. Simulate before, sign after. */
export async function authorizeSponsorship(
  op: UserOp,
  ctx: SponsorContext,
  policy: Policy,
  ledger: BudgetLedger,
): Promise<bigint> {
  const low = (a: Address) => a.toLowerCase() as Address;
  const has = (list: Address[], a: Address) => list.some((x) => isAddressEqual(low(x), low(a)));
  const limits = [policy.maxFeePerGas, policy.maxCostPerOp, policy.userDailyBudget, policy.globalDailyBudget];
  if (policy.enabled !== true || !limits.every(uint)) throw new PolicyDenied("PAYMASTER_DISABLED");
  requireWellFormed(op);
  if (!ctx.user || !address(ctx.sender) || !address(ctx.entryPoint)) throw new PolicyDenied("PAYMASTER_BAD_REQUEST");
  if (ctx.chainId !== policy.chainId) throw new PolicyDenied("PAYMASTER_WRONG_CHAIN");
  if (!isAddressEqual(low(ctx.entryPoint), low(policy.entryPoint))) throw new PolicyDenied("PAYMASTER_WRONG_ENTRYPOINT");
  if (!isAddressEqual(low(op.sender), low(ctx.sender))) throw new PolicyDenied("PAYMASTER_SENDER_NOT_ALLOWED");
  if (op.factory === "0x7702") {
    if (!op.authorization) throw new PolicyDenied("PAYMASTER_DELEGATE_NOT_ALLOWED");
  } else if (op.factory !== undefined && !has(policy.factories, op.factory)) throw new PolicyDenied("PAYMASTER_FACTORY_NOT_ALLOWED");
  if (op.authorization) {
    // chainId 0 authorizations are valid on every chain. Never sponsor one.
    if (op.authorization.chainId !== policy.chainId || !has(policy.delegates, op.authorization.address)) {
      throw new PolicyDenied("PAYMASTER_DELEGATE_NOT_ALLOWED");
    }
  }
  for (const call of decodeCalls(op.callData)) {
    if (call.value !== 0n) throw new PolicyDenied("PAYMASTER_VALUE_NOT_ALLOWED");
    const selector = call.data.length >= 10 ? slice(call.data, 0, 4).toLowerCase() : "0x";
    const rule = policy.calls.find((c) => isAddressEqual(low(c.target), low(call.target)) && c.selector.toLowerCase() === selector);
    if (rule && !rule.argsOk && AUTHORITY_SELECTORS.includes(selector)) throw new PolicyDenied("PAYMASTER_TARGET_NOT_ALLOWED");
    if (!rule || (rule.argsOk && !rule.argsOk(call.data))) throw new PolicyDenied("PAYMASTER_TARGET_NOT_ALLOWED");
  }
  if (op.maxFeePerGas > policy.maxFeePerGas) throw new PolicyDenied("PAYMASTER_FEE_TOO_HIGH");
  const cost = maxCost(op);
  if (cost > policy.maxCostPerOp) throw new PolicyDenied("PAYMASTER_OP_TOO_EXPENSIVE");

  let outcome: string;
  try {
    outcome = await ledger.reserve({
      key: reservationKey(op, ctx), user: ctx.user, cost,
      userLimit: policy.userDailyBudget, globalLimit: policy.globalDailyBudget,
    });
  } catch {
    throw new PolicyDenied("PAYMASTER_BUDGET_UNAVAILABLE");
  }
  if (outcome === "user") throw new PolicyDenied("PAYMASTER_USER_BUDGET");
  if (outcome === "global") throw new PolicyDenied("PAYMASTER_GLOBAL_BUDGET");
  if (outcome !== "ok") throw new PolicyDenied("PAYMASTER_BUDGET_UNAVAILABLE");
  return cost;
}
