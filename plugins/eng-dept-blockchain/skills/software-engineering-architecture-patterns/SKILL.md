---
name: software-engineering-architecture-patterns
description: "Use when choosing or judging an architecture, design pattern, boundary, integration or technology: sizes the decision, compares alternatives, tests it against later change and records an ADR when it matters."
license: Apache-2.0
metadata:
  department: engineering-foundations
  requires: agent-working-agreement engineering-contract software-engineering-principles
---

# Software Engineering Architecture & Design Patterns

## Purpose & When to Use

How every skill here makes design decisions. It is loaded often, so it holds the method only; the catalogues are references: [architecture styles and patterns by problem](references/catalog.md) and [design patterns](references/design-patterns.md). Read the matching one before choosing. Code-level quality (SOLID, KISS, DRY, YAGNI, coupling and the rest) is in `software-engineering-principles`; apply it inside the chosen design.

Every task states its reason **at the size given below**: a lint rule gets a few words, a new service gets the block.

## Architecture & Design Pattern Mandate

### 1. Size the decision

| Size | Examples | Do |
|---|---|---|
| **None** | formatting, lint and compiler config, copying a file this repository ships, a fix inside an existing design | a few words: the existing design or convention you follow, or "no pattern needed" and why |
| **Local** | structure inside one module, easy to reverse in a day | one line: choice and reason |
| **Significant** | new dependency or service, boundary, data store or schema style, sync or async, integration with an outside system, anything several skills must follow | the decision block below, before code |
| **Hard to reverse** | public contract, data ownership, auth model, runtime, cloud, splitting or merging services, smart contract upgradeability | decision block, **explicit user approval**, ADR |

Unsure between two: take the larger. A default already recorded in `engineering-contract`, the manifest or an ADR is not decided again; follow it.

### 2. Decide

1. **Requirement:** name the requirement or constraint that forces a choice. None: take the simplest thing that works and stop.
2. **Read what exists** and the conventions already in the project. Consistency wins over novelty unless the user approves a migration.
3. **At least two real alternatives**, one of them the simplest or "do nothing". An option nobody would choose does not count.
4. **Best fit, not habit.** Look through the catalogues below, not only the patterns you remember. Prefer proven technology the team can run (`software-engineering-principles`, Decisions). Adapter, microservices, event bus, CQRS and repository layers are options, not defaults. Say what problem each solves *here*.
5. **Change test:** pick three ordinary later changes (a CI rule added or made conditional, a provider replaced, a field or check added or removed). Does any break this or need manual repair elsewhere? Then the design is wrong; change it.
6. **Plug-and-play test** for outside tools and for our own interfaces:
   - The tool attaches at one small, stable point and can be removed without touching the core.
   - A comparable tool could replace it with few changes.
   - The project did not rewrite its internals for it. Much glue means the interface is wrong: stop and reconsider before writing more. If we own the tool, fix the tool.
7. **Failure:** what happens when each dependency is slow, down, duplicated or wrong?
8. **Cost:** what it adds to run, learn and pay for. If unproven, test the riskiest assumption with a small spike first.

### 3. The names to consider

Details, when to use and when to avoid are in the references. Naming one is not a reason to use it.

- **Creational:** Singleton, Factory Method, Abstract Factory, Builder, Prototype.
- **Structural:** Adapter, Bridge, Composite, Decorator, Facade, Flyweight, Proxy.
- **Behavioral:** Chain of Responsibility, Command, Interpreter, Iterator, Mediator, Memento, Observer, State, Strategy, Template Method, Visitor.
- **Also:** application and data, distributed systems and resilience, frontend and mobile, smart contract patterns.
- **Architectures:** modular monolith, layered, hexagonal, clean/onion, domain-driven, vertical slices, microkernel, pipes and filters, MVC, MVP, MVVM, unidirectional data flow, micro-frontends, client-server, peer-to-peer, service-oriented, service-based, microservices, gateway/BFF, event-driven, CQRS, event sourcing, actor model, space-based, serverless, service mesh, cell-based, strangler, streaming, data mesh and more.
- **Principles:** SOLID, KISS, DRY, YAGNI, composition over inheritance and others, in `software-engineering-principles`.

### 4. Disclose

**Local:** one line. "Strategy, because fees vary per network; a plain `if` would grow with each one. Assumes networks stay under ten."

**Significant and above:**

```text
Decision: <what>                    Size: <significant | hard to reverse>
Requirement: <id or constraint>
Chosen: <option> because <fit to the requirement>
Alternatives: <option> - rejected because <reason>; <option> - rejected because <reason>
Trade-off accepted: <cost>
Change test: <three changes> -> <result of each>
Undo: <how, or why it cannot be undone>
Evidence: <doc link, spike result or measurement>; assumptions: <list>
```

### 5. Record

Significant: `manifest.mjs record decision <id> --title "..." --alternatives "a;b" --status accepted`. Hard to reverse: also an ADR through `engineering-docs-adr-runbooks`, linked with `--adr docs/adr/NNNN-<slug>.md`, and approval on the stage. Never edit an accepted ADR; supersede it.

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before anything destructive, costly, public, or aimed at a shared or production system. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Choose deliberately and say why.** Before designing or changing code, consult `software-engineering-architecture-patterns` (architectures and design patterns) and `software-engineering-principles`. State which architecture, pattern and principle you follow and the reason, at the size the first skill gives. Order: correct and safe, then the simplest thing that meets the requirement (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## Topology & Execution Mode

Standalone services by default; monorepo when requested or already present. The method is the same for both, and for greenfield and brownfield.

## Handoff Contract

- **Consumes:** approved spec (`requirements-intake-and-spec`), manifest, existing ADRs, code.
- **Produces:** decision block, manifest decision entries, ADRs. No code.
- **Next Recommended Skills:** `engineering-docs-adr-runbooks`, `threat-modeling`, `implementation-planning`.

## Prerequisites & Latest-Version Check

Any claim about what a technology supports, costs or limits comes from its current documentation, with the link in the decision block.

## Inputs to Confirm

Quality targets, budget, team skills, forbidden or required technology, what may never break. Missing for a hard-to-reverse decision: ask, do not assume.

## Step-by-Step Procedure

### Greenfield Path
1. Start from the approved requirements. Draw the system boundary: users, outside systems, data owners.
2. Default to a modular monolith with one database. Split only for an independent scaling, security, ownership or release need that a requirement names.
3. Decide in order: data ownership, trust boundaries and auth, sync or async, deploy unit, then technology.
4. Show the decision blocks and get approval before scaffolding. **Stop here until the user says yes.**

### Brownfield Path
1. Describe the architecture that exists, from imports, schema and traffic, not from the README:
   ```bash
   git log --since=1.year --name-only --format= | grep . | sort | uniq -c | sort -rn | head -20   # where change happens
   git grep -nE "createConnection|new Pool|MongoClient|DATABASE_URL|MONGODB_URI" -- ':!*.md'        # who touches which data
   git grep -lE "fetch\(|axios|http\.Get|httpx|requests\." -- ':!*test*' | head -40                 # outside calls
   ls docs/adr 2>/dev/null
   ```
2. Name the specific pain with evidence (failures, change cost, load). No evidence: leave it.
3. Prefer a seam and one increment (strangler, branch by abstraction, expand and contract) over a rewrite. Keep the old path until the new one is proved by comparison.

## Owned Files & Environment Contract

None. ADRs belong to `engineering-docs-adr-runbooks`, the manifest to `engineering-contract`.

## Verification & Smoke Tests

```bash
node <engineering-contract>/scripts/manifest.mjs validate engineering-manifest.json
```

Where a boundary can be checked by a tool (import rules, schema grants, contract diff), add that check to `scripts/verify.d/` and show it failing once on a deliberate violation. Otherwise the reviewer repeats the change test with one change of their own (`code-review-workflow`).

## Common Failure Modes & Rollback

- **Ritual disclosure:** a pattern named with no problem behind it. Delete the statement or the pattern.
- **Alternatives invented afterwards:** the decision was already made. Say so and review it honestly.
- **Layers with one implementation and no test or swap need:** remove them.
- **Wrong decision found later:** supersede the ADR, use its Undo line, migrate in increments. Data decisions: see `database-migration-safety`.
