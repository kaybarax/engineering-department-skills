# Engineering Department Skills — Authoring & Usage Guide

This repository contains standalone, composable, **topology-agnostic, lifecycle-agnostic, and cloud-agnostic** AI agent skills representing a full software engineering department.

## 3-Layer Composable Architecture

1. **Layer 1 — Entry-Point Orchestrator (`engineering-department-orchestrator`)**
   - Optional single entry point for both **greenfield** (new projects) and **brownfield** (existing codebases).
   - Maintains a lightweight `engineering-manifest.json` capturing topology, detected/chosen services, ports, contracts, design token outputs, and cloud target, then invokes specialist skills in dependency order.
2. **Layer 2 — Standalone Specialist Skills (`skills/<skill-name>/SKILL.md`)**
   - Flat 1-level directory so Antigravity, Claude Code, Codex, and other harnesses auto-discover skills directly.
   - Every skill works **100% standalone** without the orchestrator, AND chains cleanly with other skills via a lightweight **Handoff Contract** (`Consumes`, `Produces`, `Next Recommended Skills`).
3. **Layer 3 — Cross-Cutting Guardrails**
   - `software-engineering-architecture-patterns` (mandatory companion linked by every skill).
   - Quality & security skills (`eslint-typescript-setup`, `husky-security-hooks`, `typescript-strict-config`, `prettier-formatting-setup`).

## Mandatory Rules for Authoring Every Skill

1. **Always apply & declare Architecture and Design Patterns**: Every skill MUST link to `skills/software-engineering-architecture-patterns/SKILL.md`. Whenever an agent invokes any skill to create, build, or modify code or infrastructure, it MUST:
   - Select the most appropriate software architecture and design pattern(s) for the task.
   - Explicitly report to the user **which architecture and design pattern(s) it is following and why** (including key trade-offs).
2. **Topology-Agnostic by Default (Standalone First, Monorepo Optional)**:
   - Default to **standalone / independent service** mode (own repo, own manifest, `Dockerfile`, env contract, health endpoints) so users can assemble decoupled microservices on their own VPS or cloud.
   - Optionally support **monorepo** mode only when requested or when an existing workspace is detected.
3. **Dual-Mode Lifecycle (`greenfield` vs. `brownfield`)**:
   - Always run a read-only discovery check first.
   - On **brownfield** repos, report gaps/conflicts before writing, preserve existing conventions unless migration is approved, adopt incrementally (additive or Strangler Fig), and verify existing tests still pass.
4. **Cloud & Provider Agnosticism**:
   - Infrastructure and deployment skills MUST keep core architecture, module vocabulary, and deployable contracts (`Dockerfile`, `/health/ready`, `.env.example`) provider-agnostic, treating specific clouds (AWS, GCP, Azure, DigitalOcean, Hetzner, Cloudflare, bare-metal VPS) as pluggable targets.
5. **Always check live latest versions**: Every bootstrap skill MUST instruct the agent to verify the latest stable package/framework/CLI version on the web before generating files.
6. **Standard `SKILL.md` structure**:
   - YAML frontmatter (`name` matching folder name, concise trigger-focused `description`)
   - Purpose & When to Use
   - Architecture & Design Pattern Mandate (link to `software-engineering-architecture-patterns`)
   - Topology (`standalone` vs. `monorepo`) & Execution Mode (`greenfield` vs. `brownfield`)
   - Handoff Contract (`Consumes`, `Produces`, `Next Recommended Skills`)
   - Prerequisites & Latest-Version Check
   - Inputs to Confirm
   - Step-by-Step Procedure (Greenfield & Brownfield paths)
   - Owned Files & Environment Contract
   - Verification & Smoke Tests
   - Common Failure Modes & Rollback
7. **Validate before committing**: Run `./scripts/validate-skills.sh` after creating or updating any skill.
