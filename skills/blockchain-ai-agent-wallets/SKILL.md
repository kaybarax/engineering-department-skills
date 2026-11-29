---
name: blockchain-ai-agent-wallets
description: >-
  Build sandboxed AI-agent wallets with a deterministic policy engine (spending limits, contract/
  selector allowlists, velocity caps), human-in-the-loop approval workflows, replay protection,
  immutable audit logs, and prompt-injection / runaway-action guardrails.
---

# Blockchain AI-Agent Wallets

## Purpose & When to Use

Use this skill whenever an autonomous or semi-autonomous AI agent needs to hold funds, pay for APIs/compute (e.g., USDC micropayments), or execute on-chain transactions. Because LLMs are vulnerable to prompt injection, hallucinated parameters, and runaway loops, **an AI agent MUST NEVER hold raw unrestricted private keys**. This skill builds a sandboxed agent wallet architecture enforced by a deterministic policy engine, on-chain session/spend limits, human-in-the-loop (HITL) approvals, replay protection, and tamper-evident audit logs.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Zero-Trust Policy Enforcement Point (PEP) + Sandboxed Signer (Hexagonal)** — the LLM/agent runtime is treated as an **untrusted caller** that can only submit structured *Action Intents*. A separate, deterministic Policy Engine evaluates hard rules and routes approved intents to an isolated KMS/MPC/ERC-4337 session-key signer (never accessible to the LLM process).
- **Recommended Design Patterns:**
  - **Defense-in-Depth Dual-Enforcement Pattern:** Enforce spending limits and target allowlists **both** off-chain in the Policy Engine **and** on-chain via smart-account session-key modules (`blockchain-account-abstraction`) so even a compromised backend cannot drain the treasury.
  - **Policy / Specification Pattern:** Compose deterministic rules (`TargetAllowlistRule`, `SelectorAllowlistRule`, `PerTxCapRule`, `RollingWindowSpendRule`, `VelocityRateLimitRule`, `SimulationDiffRule`).
  - **Human-in-the-Loop (HITL) State Machine Pattern:** Route intents above the autonomous threshold through `PENDING_HUMAN_APPROVAL` -> `APPROVED` | `REJECTED` | `EXPIRED`, binding the approval signature to the exact canonical transaction hash (preventing TOCTOU tampering).
  - **Append-Only Audit Log + Idempotency/Nonce Pattern:** Record every proposed, denied, escalated, and executed intent with hash-chained audit records and strict intent IDs + chain nonces to prevent replays.

## Topology & Execution Mode

- **Standalone (Default):** Independent Agent Wallet Policy & Signer service (`src/`, `config/agent-policy.json`, `Dockerfile`, `.env.example`, `/health/ready`) called by any agent framework (MCP, LangGraph, CrewAI, ADK, custom tool runner).
- **Monorepo (Optional):** Lives under `apps/agent-wallet/` (or `apps/api/src/agent-wallet/`) with a thin client tool SDK in `packages/services/src/agent-wallet/`.
- **Greenfield Mode:** Scaffolds sandboxed wallet boundary, deterministic policy engine, transaction simulator, HITL approval workflow, replay-protected executor, tamper-evident audit log, and prompt-injection/runaway-action safety docs.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect where agent private keys live, what tools can call `sendTransaction`, whether prompt text can influence recipient/amount/calldata, and whether kill switches exist). Report critical vulnerabilities immediately (e.g., `AGENT_PRIVATE_KEY` in LLM env vars, arbitrary calldata execution, missing spend caps). Migrate incrementally by moving keys into an isolated signer service behind the Policy Engine.

## Handoff Contract

- **Consumes:**
  - Smart-account session key or KMS/MPC signer (`blockchain-account-abstraction`), RPC endpoint with simulation support, and operator approval channel (webhook/UI/Slack/passkey).
- **Produces:**
  - Agent Intent API (`POST /v1/agent-wallet/intents`, `GET /v1/agent-wallet/intents/:id`), HITL Approval API (`POST /v1/agent-wallet/approvals/:id/decision`), and Emergency Kill Switch (`POST /v1/agent-wallet/agents/:id/freeze`).
  - Deterministic Policy Engine, immutable audit log store, and `docs/agent-wallet-safety-guardrails.md`.
- **Next Recommended Skills:** `blockchain-account-abstraction`, `blockchain-stablecoin-payments`, `blockchain-compliance-identity`, `opentelemetry-observability`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web**:
- EVM/AA SDKs: `viem` (with `simulateContract` / `viem/account-abstraction`), `zod` (strict intent schema validation)
- Key isolation: Cloud KMS / HSM / MPC signer SDK or ERC-7579 session-key module; never store production root keys in plaintext `.env`.

## Inputs to Confirm

1. **Autonomy tier & limits:** Max autonomous per-tx spend (e.g., `$10 USDC`), rolling 24h cap (e.g., `$100 USDC`), and max transactions per hour?
2. **Allowed actions:** Explicit allowlist of `(chainId, targetContract, functionSelector, recipientPolicy)` — arbitrary calldata MUST be denied by default.
3. **Human approval trigger:** Which intents require HITL approval (e.g., amount > autonomous threshold, new recipient address, or contract approval)?
4. **Sandbox vs. mainnet:** Start on testnet/forked Anvil sandbox with dry-run simulation before enabling mainnet signing?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Enforce Process & Key Isolation (`docs/agent-wallet-safety-guardrails.md`):**
   - Keep signing keys completely outside the LLM/agent runtime. The agent receives only a scoped API token (`AGENT_ID` + bearer token) to submit typed `ActionIntent` payloads.
2. **Define Strict Typed Intent Schema (`src/domain/action-intent.ts`):**
   - Reject raw hex calldata from the LLM. Require structured intents: `{ intentId, agentId, chainId, actionType ("ERC20_TRANSFER" | "PAY_INVOICE" | ...), tokenAddress, recipient, amountMinor, reason, expiresAt }`.
   - Enforce unique `intentId` (replay protection) and short `expiresAt` (e.g., 5 minutes).
3. **Build Deterministic Policy Engine (`src/policy/policy-engine.ts`, `config/agent-policy.json`):**
   - Evaluate in strict order:
     1. Agent not frozen (`killSwitch === false`).
     2. Chain, token/contract, selector, and recipient pass explicit allowlist + sanctions/denylist check.
     3. `amountMinor <= maxPerTxMinor` and `rolling24hSpend + amountMinor <= max24hMinor`.
     4. Velocity check (`txCountLastHour < maxTxPerHour`) to stop runaway agent loops.
     5. Pre-execution simulation (`eth_call` / balance-diff check) succeeds and matches expected net outflow.
   - Decision output: `ALLOW_AUTO`, `REQUIRE_HUMAN_APPROVAL`, or `DENY(reasonCode)`.
4. **Implement Human-in-the-Loop (HITL) Approval Workflow (`src/services/hitl-approval.ts`):**
   - Persist canonical hash `intentHash = sha256(canonicalJson(intent))`.
   - Notify human approver with human-readable summary (recipient, amount, simulated balance diff, agent rationale).
   - Verify approver authentication + `approvedIntentHash === intentHash` + non-expired TTL before executing.
5. **Implement Replay-Protected Executor & Tamper-Evident Audit Log (`src/services/executor.ts`, `src/services/audit-log.ts`):**
   - Acquire distributed lock per agent wallet to serialize nonces and prevent concurrent double-spend bypasses of rolling caps.
   - Append every state change (`PROPOSED`, `DENIED`, `ESCALATED`, `APPROVED`, `SUBMITTED`, `CONFIRMED`, `FROZEN`) to an append-only audit table with `prevRecordHash` chaining, `agentId`, `promptTraceId`, `policyVersion`, and `txHash`.
6. **Document Prompt-Injection & Runaway-Action Guardrails (`docs/agent-wallet-safety-guardrails.md`):**
   - Treat all external content (web pages, emails, tool outputs, token metadata, memos) as untrusted data — never allow untrusted data to dynamically modify `agent-policy.json` or expand recipient allowlists.
   - Require circuit breakers that auto-freeze the agent after `N` consecutive policy denials (classic indicator of a prompt-injection attack or runaway loop).

### Path B: Brownfield

1. **Read-only audit:** Locate all private keys, wallet tool definitions, RPC signers, and agent prompt pipelines.
2. **Report findings:** Flag any key exposed to the agent process, unrestricted `sendTransaction`/arbitrary calldata tools, missing velocity/spend caps, or absent audit logs.
3. **Incremental hardening:** Rotate exposed keys immediately, move signing into a separate service behind `policy-engine.ts`, replace raw calldata tools with typed intents, and enforce on-chain session-key caps.

## Owned Files & Environment Contract

- **Owned files:** `src/domain/action-intent.ts`, `src/policy/policy-engine.ts`, `src/services/{hitl-approval,executor,audit-log,simulator}.ts`, `src/api/agent-wallet/*`, `config/agent-policy.json`, `docs/agent-wallet-safety-guardrails.md`, `Dockerfile`, `.env.example`.
- **Environment variables:**
  - `DATABASE_URL`, `REDIS_URL` (distributed spend-cap lock & rate limits), `PORT` (default `3008`)
  - `RPC_URL`, `SIGNER_MODE` (`sandbox` | `session-key` | `kms`), `AGENT_POLICY_PATH`
  - `MAX_CONSECUTIVE_DENIALS_BEFORE_FREEZE` (default `5`), `HITL_APPROVAL_TTL_SECONDS` (default `900`)

## Verification & Smoke Tests

```bash
# 1. Run unit tests (prompt-injection recipient swap, cap bypass concurrency, replay intentId, auto-freeze)
pnpm typecheck && pnpm lint && pnpm test

# 2. Verify disallowed recipient/overspend is denied or escalated to HITL (never auto-executed)
curl -sf -X POST http://localhost:3008/v1/agent-wallet/intents \
  -H "Authorization: Bearer $AGENT_TOKEN" -H "Content-Type: application/json" \
  -d '{"intentId":"intent-1","chainId":84532,"actionType":"ERC20_TRANSFER","recipient":"0xUNLISTED","amountMinor":"999999999"}'

# 3. Verify emergency kill switch freezes agent immediately
curl -sf -X POST http://localhost:3008/v1/agent-wallet/agents/agent-1/freeze
```

## Common Failure Modes & Rollback

- **Concurrent requests bypassing daily spend cap:** Always wrap cap check + spend reservation in an atomic DB transaction or Redis distributed lock per `agentId`.
- **Prompt injection tricking agent into draining to attacker address:** Mitigated by strict recipient/contract allowlists, typed intents, HITL for novel recipients, and auto-freeze after repeated denials.
- **TOCTOU between human approval and execution:** Bind human approval to `sha256(canonicalIntent)` and reject execution if any field or simulation result changed.
- **Rollback:** Trigger `POST /v1/agent-wallet/agents/:id/freeze` (and revoke the on-chain session key if using EIP-4337/7702) to halt all agent activity instantaneously while preserving full audit logs for forensics.
