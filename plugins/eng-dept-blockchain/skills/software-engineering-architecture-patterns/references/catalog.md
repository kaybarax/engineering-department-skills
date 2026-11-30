# Architecture and pattern catalogue

Look up a candidate here after sizing the decision. Design patterns, with all 23 classic ones: [design-patterns.md](design-patterns.md). A row is a starting point, not a justification. "Avoid when" matters as much as "fits".

## Architecture styles

Every style an agent should know by name. Choose the simplest that meets a named requirement; styles combine.

### Inside one application

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Modular monolith | default for a backend | modules own their tables and expose an interface; no cross-module table access | parts need separate scaling, security or release |
| Monolith, single deploy | small product, one team | clear folders, one database | modules are already fought over |
| Layered (n-tier) | simple data-entry services | no business rules in controllers | rules are complex |
| Hexagonal (ports and adapters) | several real outside systems, or core rules to test alone | core imports no framework or driver | one database and little logic |
| Clean / onion | large, long-lived rules | dependencies point inwards only | small service; the mapping cost is never repaid |
| Domain-driven design (bounded contexts, aggregates) | complex domain with experts and its own language | one model per context, explicit context map | simple data entry |
| Vertical slices | many independent use cases | each slice holds its handler, rules and tests | heavy shared rules |
| Microkernel (plug-in) | a stable core that others extend | small versioned plug-in contract; the core works with none | no third party or variant exists |
| Pipes and filters | staged processing of data | stages independent, typed and restartable | stages share much state |
| Blackboard | many specialists improve one shared solution | controlled writes, clear stop condition | a fixed sequence solves it |
| Rule engine | rules change often, by non-developers | versioned, tested, explainable rules | a few stable rules |
| Batch processing | large scheduled volumes | checkpoints, idempotent, bounded windows | results are needed at once |

### User interfaces

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| MVC | server-rendered or classic UI frameworks | thin controllers, no logic in views | the framework uses another model |
| MVP | UI logic tested without the view | presenter knows a view interface | components already separate it |
| MVVM | data-binding platforms (mobile, desktop) | view model has no view reference | no binding |
| Unidirectional data flow (Flux, Redux, MVI) | complex shared client state | one direction, pure updates | server state, or local state is enough |
| Component-based, feature-based | web and mobile clients | feature owns UI, state and data access; primitives stay pure | a few pages |
| Atomic design | design systems | tokens, then primitives, then composites | no shared library |
| Islands / static first | content sites | interactive parts only where needed | application-like screens |
| Server-driven UI | UI changes without app release | versioned component contract, fallbacks | stable screens |
| Micro-frontends | separate teams release parts of one site | shared shell, contracts and design system | one team |

### Across services

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Client-server | almost every networked product | server owns the truth, clients are untrusted | offline-only |
| Peer-to-peer | no central owner, local sync, collaboration | identity, conflict rules, discovery | a server is acceptable |
| Service-oriented (SOA) | existing enterprise services to reuse | contracts owned by services, no logic in the bus | new small product |
| Service-based | a few coarse services, often one database | clear ownership in that database | one deploy is enough |
| Microservices | separate ownership, scaling or security need named by a requirement | one data owner each, versioned contracts, tracing, independent deploy | one team, unclear boundaries |
| Gateway / BFF | several clients or backends behind one edge | routing, auth check, limits, composition; owns no domain tables | one client and one backend |
| Event-driven (broker or mediator) | side effects that may happen later, many consumers | versioned events, idempotent consumers, dead-letter handling, replay | caller needs the result now |
| Orchestration / choreography | a process across services | one owner of the flow, or events with clear owners | one service can do it |
| CQRS / read models | reads and writes differ strongly, projections, indexers | rebuildable read side, stated staleness | ordinary data entry |
| Event sourcing | history is the product (ledger, audit) | immutable events, snapshots, schema evolution | only an audit log is needed |
| Actor model | very many independent, stateful, concurrent entities | one mailbox each, no shared memory, supervision | little concurrency |
| Space-based | extreme, spiky concurrent load | in-memory grid, asynchronous persistence | normal load |
| Serverless functions | spiky or rare work | stateless, idempotent, bounded time, pooled connections | steady load, long jobs, low latency |
| Service mesh | many services need uniform network policy | platform owns it | few services |
| Cell-based | limit the blast radius at large scale | routing by tenant, isolated cells | one region or small scale |
| Multi-tenant (pool, bridge, silo) | one product, many customers | enforced isolation (see Patterns by problem) | single customer |
| Edge / CDN compute | work close to users | small state, graceful origin fallback | strong consistency needed |
| Strangler / branch by abstraction | replacing a running system | route by route, comparison before cutover, removal date | small enough to replace at once |

### Data, AI and chains

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Streaming (Kappa) | one code path for live and replayed data | replayable log, idempotent processing | batch is enough |
| Lambda architecture | separate batch and speed layers are required | one definition of each metric | two code paths can be avoided |
| Warehouse, lake, lakehouse | analytics over many sources | owned schemas, quality checks, lineage | one operational database answers it |
| Data mesh | many domains own data products | platform, contracts, governance | one data team |
| Retrieval-augmented generation | answers from your own documents | access checks on retrieval, citations, evaluation | a search page is enough |
| Agent with tools, multi-agent | open-ended tasks with checkable results | least privilege, sandbox, limits, approval for risky effects | a fixed workflow solves it |
| On-chain core, off-chain services | smart contracts | minimal chain state, indexer rebuildable from events | a database is enough |
| Infrastructure as code, immutable infrastructure, GitOps | all managed infrastructure | reviewed plans, digests, drift detection | throw-away experiments |

## Principles

- One reason to change per module. Depend on interfaces at real boundaries only.
- Remove duplication of the same business rule; leave accidental similarity alone (rule of three).
- Simplest design that meets today's requirements with a clean seam for the likely next one.
- Composition before inheritance. Validate at the edge; one error shape (`engineering-contract`).
- Make invalid states impossible to represent before adding checks for them.

## Patterns by problem

| Problem | Options |
|---|---|
| Use an outside tool or provider | published API or protocol directly; plug-in or hook the tool offers; adapter; facade; anti-corruption layer when its model would leak into ours |
| Let others extend ours | events or webhooks; plug-in folder; registry; strategy; versioned API |
| Choose behaviour at run time | function parameter; strategy; feature flag; state machine for lifecycles |
| Build complex objects | function with options; builder; factory when the type depends on input |
| Cross-cutting concerns | middleware chain; decorator; proxy; aspect in the platform (mesh, gateway) |
| Data access | direct queries in the module; query object; repository when storage really varies or rules need isolation |
| Change state and publish an event | transactional outbox; change data capture; never two separate writes |
| Business step across services | saga with compensation; workflow engine; or merge the services |
| Retried requests, webhooks, jobs | idempotency key with stored result; unique constraint; natural key (`idempotency-durable-operations`) |
| Failing dependency | timeout first; retry with backoff and jitter for idempotent calls; circuit breaker; bulkhead; fallback with stated staleness |
| Overload | admission limit; queue with bound; backpressure; load shedding; rate limit per tenant |
| Long work | job with checkpoint, lease and dead-letter queue; resumable workflow |
| Concurrent edits | optimistic version; unique constraint; short lock; single writer |
| Multi-tenancy | row-level with enforced policy; schema per tenant; database per tenant (isolation against cost) |
| Schema or API change | expand, migrate, contract; tolerant reader; versioned contract |
| Safe release | flag; canary; blue/green; promote one verified digest |

## Starting points by area

| Area | Usual start | Decide deliberately |
|---|---|---|
| Backend APIs (`nestjs-api-bootstrap`, `bun-elysia-api-bootstrap`, `python-fastapi-pydantic-bootstrap`, `go-service-bootstrap`) | modular monolith, middleware chain, validation at the edge | hexagonal, repository |
| Gateway and BFF (`elysia-api-gateway-bootstrap`, `gateway-graphql-mobile-bff`) | proxy with composition, timeouts, limits | whether a gateway is needed at all |
| Web and mobile (`nextjs-web-bootstrap`, `react-vite-spa-bootstrap`, `angular-web-bootstrap`, `react-native-expo-bootstrap`, `flutter-mobile-bootstrap`) | feature folders, generated API client, server state cache | global client state, micro-frontends |
| Design system | tokens, headless behaviour, compound components | own library or existing one |
| Data and migrations (`postgresql-migrations-orm`, `mongodb-migrations-seeding`) | one owner per table, constraints in the database, expand and contract | store type, tenancy, sharding |
| Workers and events (`async-queue-workflow-service`, `blockchain-ingestion-worker`) | idempotent consumer, outbox, checkpoint, dead-letter queue | broker, workflow engine, ordering |
| Platform services (notifications, billing, media, search, audit) | provider API behind one module; webhook idempotency; ledger for money | build or buy |
| Auth (`identity-provider-auth-contract`) | outside identity provider, gateway check plus service check | token model, tenancy, policy engine |
| Infrastructure and CI | immutable artefact by digest, least privilege, one gate (`scripts/verify.sh`) | platform, state layout |
| Observability | open telemetry protocol, RED and USE metrics, symptom alerts | vendor, sampling |
| Input validation and logging (`schema-validation-zod-joi`, `structured-logging-pino-winston`) | parse at the boundary; one small port, one library behind it | which library, strictness of existing boundaries |
| Testing | many fast tests near the code, real dependencies at the edge, few end-to-end | level per risk |
| Smart contracts | small on-chain core, checks-effects-interactions, pull payments, two-step ownership | upgradeability, custody, oracle |
| AI agents | least privilege, sandbox, human approval for effects, untrusted input kept as data | autonomy, model, memory |
