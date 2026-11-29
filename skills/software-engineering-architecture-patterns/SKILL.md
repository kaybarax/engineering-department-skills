---
name: software-engineering-architecture-patterns
description: >-
  Cross-cutting software engineering architecture and design patterns guide.
  MANDATORY companion skill for all skills in this repository: consult it before
  designing, bootstrapping, or modifying any service, app, package, contract, or
  infrastructure so the most apt architecture and design patterns are applied and
  explicitly explained to the user.
---

# Software Engineering Architecture & Design Patterns

This is the foundational, cross-cutting skill for **Engineering Department Skills**. Every other skill in this repository links here so that every artifact produced—whether a NestJS API, Bun/Elysia gateway, Next.js or React Native app, smart contract, ingestion worker, or Terraform module—follows deliberate, well-justified software engineering principles rather than ad-hoc code.

## Mandatory Disclosure Protocol

Whenever you invoke **any** skill in this repository to create, build, or modify code, you MUST:

1. **Choose the Architecture** that best fits the component's role, scale, and boundaries.
2. **Choose the Design Pattern(s)** that best solve the concrete structural, creational, behavioral, or distributed-systems problem.
3. **State Your Choices Explicitly** in your response to the user using a concise block:
   - **Architecture**: `<Pattern Name>` — why it fits this component and what boundary it protects.
   - **Design Patterns**: `<Pattern(s)>` — what problem each solves here and any notable trade-off.

---

## Part 1: Software Architecture Styles

Select the architectural style that matches the component's scope and operational constraints:

| Architecture | Best Used For | Key Boundaries & Rules |
| --- | --- | --- |
| **Modular Monolith** | Default starting point for backend APIs (`nestjs-api`, `bun-elysia-api`) | Domain modules (`auth`, `todo`, `payments`) own their schemas, repositories, and services; no cross-module DB reach-in. |
| **Hexagonal (Ports & Adapters)** | Services with swappable external I/O (DBs, caches, RPCs, payment/KYC providers) | Core domain depends only on interfaces (ports); DB/HTTP/blockchain clients live in outer adapters. |
| **Clean / Onion Architecture** | Complex business domains with strict inward dependency direction | Entities -> Use Cases -> Interface Adapters -> Frameworks/Drivers. Inner layers never import outer layers. |
| **Layered (N-Tier)** | Simple CRUD apps or small utilities where extra indirection adds no value | Presentation/Controller -> Application/Service -> Data Access/Repository. Keep business logic out of controllers. |
| **API Gateway / BFF (Backend for Frontend)** | Routing and protocol translation (`elysia-api-gateway`, mobile GraphQL BFF) | Owns public routing, auth verification, rate limits, composition, and telemetry; never owns domain DB tables. |
| **Event-Driven / Pub-Sub** | Async side effects, ingestion workers, notifications, audit logs | Producers emit versioned immutable events (`eventId`, `correlationId`, `occurredAt`); consumers are idempotent with DLQs. |
| **Microservices** | Extracted only when independent scaling, security boundary, or deploy cadence justifies network ops | Strict database-per-service ownership, versioned contracts (OpenAPI/AsyncAPI), circuit breakers, distributed tracing. |
| **Strangler Fig** | Incremental migration (e.g., NestJS -> Bun/Elysia or monolith -> extracted service) | Route traffic through the gateway with canary weights, shadow reads, and contract parity tests before cutover. |
| **CQRS (Command Query Responsibility Segregation)** | Read-heavy dashboards, blockchain indexers/projections, audit views | Separate write commands (validated domain state) from optimized read projections updated asynchronously. |
| **Feature-Sliced / Component-Driven UI** | Web (`nextjs-web`, `angular-web`) and Mobile (`react-native-expo`, `flutter-mobile`) frontends | Co-locate feature UI, state, and API hooks; keep shared primitives pure inside design-system packages. |

---

## Part 2: Core Engineering Principles

Apply these invariants across every layer:

- **SOLID**:
  - **S**ingle Responsibility — One reason to change per module/class/function.
  - **O**pen/Closed — Extend behavior via composition, plugins, or strategies rather than modifying core branches.
  - **L**iskov Substitution — Implementations of an interface (e.g., chain adapters, cache stores) honor the same contract and failure semantics.
  - **I**nterface Segregation — Prefer small, role-specific interfaces over bloated god-interfaces.
  - **D**ependency Inversion — High-level domain policies depend on abstractions, injected at composition root.
- **DRY vs. WET (Rule of Three)**: Extract shared abstractions only when duplication represents the *same* business concept, not accidental similarity across bounded contexts.
- **KISS & YAGNI**: Pick the simplest pattern that satisfies current requirements and preserves clean seams for future extraction.
- **Composition over Inheritance**: Favor small composable functions, hooks, mixins, or middleware pipelines over deep class hierarchies.
- **Fail Fast & Explicit Contracts**: Validate all external inputs at the boundary (DTOs, TypeBox/Zod schemas, env schemas) and return typed, consistent error envelopes.

---

## Part 3: Design Patterns Catalog

### Creational Patterns
- **Factory / Abstract Factory** — Instantiate runtime- or network-specific implementations behind a common interface (e.g., `BlockchainServiceFactory.create(network)` for Polygon, Base, Solana, Polkadot).
- **Builder** — Construct complex immutable configurations, queries, or transactions step-by-step (e.g., OpenAPI routes, smart-wallet UserOperations, Terraform module inputs).
- **Dependency Injection (DI)** — Wire concrete adapters (Mongo, Redis, logger, clock) into services for testability and decoupling.
- **Singleton (Scoped)** — Share stateless connection pools or telemetry providers (Mongo client, Redis pool, OTEL tracer) without global mutable state.

### Structural Patterns
- **Adapter** — Translate third-party SDKs, RPC providers, or legacy APIs into internal domain interfaces.
- **Facade** — Expose a simple, unified entry point over complex subsystems (e.g., `@todo/services` SDK or a gateway aggregation endpoint).
- **Proxy / Middleware / Decorator** — Wrap cross-cutting concerns cleanly: auth guards, rate limiting, caching, logging, tracing, retries, and request validation.
- **Repository** — Encapsulate persistence queries and ORM/ODM details behind domain-oriented collections.
- **Anti-Corruption Layer (ACL)** — Protect your domain model from leaking external/on-chain/legacy schemas.

### Behavioral Patterns
- **Strategy** — Swap algorithms at runtime (e.g., auth verification strategy, canary routing strategy, fee estimation, cache eviction).
- **Chain of Responsibility** — Ordered middleware pipelines (CORS -> Request ID -> Auth -> Rate Limit -> Route Handler -> Error Envelope).
- **Observer / Event Emitter** — Decouple domain state changes from side effects (metrics, cache invalidation, audit events).
- **Command** — Encapsulate actions with metadata for queuing, idempotency, retries, or undo (e.g., ingestion jobs, payment intents).
- **State Machine** — Model explicit lifecycle transitions (e.g., payment `pending -> confirmed -> settled | failed | refunded`, cross-chain bridge status) to prevent invalid states.
- **Template Method** — Define an invariant workflow skeleton (e.g., migration runner, contract deploy pipeline) while letting subclasses/adapters supply chain-specific steps.

### Distributed Systems & Cloud Resilience Patterns
- **Transactional Outbox** — Persist domain state and outgoing event in the same DB transaction so events are never lost between DB commit and broker publish.
- **Idempotency Key** — Deduplicate retried writes, webhooks, payments, and blockchain event ingestion safely.
- **Circuit Breaker & Exponential Backoff with Jitter** — Prevent cascading failures when upstream APIs or blockchain RPCs degrade.
- **Bulkhead & Rate Limiting** — Isolate resource pools and protect downstreams from noisy neighbors or abuse.
- **Checkpoint & Dead-Letter Queue (DLQ)** — Track worker progress durably and quarantine poison messages without halting the pipeline.
- **Health Check (Liveness vs. Readiness)** — Separate process liveness (`/health/live`) from dependency readiness (`/health/ready`).

### Frontend & Mobile Patterns
- **Container / Presentational (or Server / Client Components in Next.js)** — Separate data fetching and side effects from pure, testable UI components.
- **Compound Components & Headless UI** — Build flexible, accessible design-system components without prop explosion.
- **Optimistic UI with Rollback** — Keep interactions snappy while safely reverting on server failure.
- **Normalized Client Cache / BFF Query Co-location** — Prevent over-fetching on mobile (GraphQL) and stale state across screens.

### Smart Contract & Web3 Patterns
- **Checks-Effects-Interactions (CEI)** — Guard against reentrancy by validating inputs, updating state, and only then making external calls.
- **Pull over Push Payments** — Let recipients withdraw funds rather than pushing transfers inside loops.
- **Access Control (RBAC / Ownable2Step / Multisig + Timelock)** — Separate operational roles from upgrade/treasury authority.
- **Emergency Stop (Pausable)** — Allow rapid containment of critical exploits with clear unpause governance.
- **Upgradeability Discipline (Immutable by default; UUPS/Transparent Proxy only when justified)** — Prefer immutable contracts unless governance explicitly requires upgrades.

---

## Quick Decision Matrix (By Skill Category)

| Domain / Skill Family | Default Architecture | Go-To Design Patterns |
| --- | --- | --- |
| **Backend APIs** (NestJS, Bun/Elysia) | Modular Monolith + Hexagonal adapters | DI, Repository, Strategy, Chain of Responsibility, State Machine |
| **API Gateway / BFF** (Elysia) | API Gateway / BFF + Strangler Fig | Proxy, Chain of Responsibility, Circuit Breaker, Facade |
| **Web / Mobile Frontends** (Next.js, Angular, RN, Flutter) | Feature-Sliced + Component-Driven | Server/Client split, Compound Components, Adapter (API SDK), Optimistic UI |
| **Ingestion / Async Workers** | Event-Driven + CQRS | Idempotency Key, Checkpoint + DLQ, Retry/Backoff, Outbox |
| **Smart Contracts** (EVM, Solana, Polkadot) | Minimal On-Chain Core + Off-Chain Indexer | CEI, Pull Payments, RBAC/Timelock, Pausable, Factory |
| **Infrastructure & CI/CD** (Terraform, Docker, K8s, GHA) | Immutable Infrastructure + Least Privilege | Modular Composition, Blue/Green or Canary, Health Probes |

---

## Verification Checklist

Before finishing any implementation task, verify:
- [ ] Architecture style is named and justified for the component's scope.
- [ ] Design pattern(s) used are named, justified, and reflected cleanly in the file/module layout.
- [ ] No unnecessary over-engineering (YAGNI respected; abstractions earn their keep).
- [ ] Boundaries (data ownership, env/secrets, error envelopes, types) are enforced.
