# Architecture and pattern catalogue

Look up a candidate here after sizing the decision. Start from the requirement: [architecture-quality-attributes.md](architecture-quality-attributes.md) maps requirements to styles and tactics. Design patterns, with all 23 classic ones: [design-patterns.md](design-patterns.md). A row is a starting point, not a justification. "Avoid when" matters as much as "fits".

## How to use the styles

- A style constrains the whole; a pattern solves one problem inside it. Styles combine: choose one per level below, and only for levels a requirement touches.
- Decide in order: domain boundaries, data ownership, structure inside, split across services, communication, then deployment. Security applies at every level.
- Different parts may need different styles. Name the one part that needs the costly style and keep it there.
- The unit of deployment, the data owner and the team should line up. If they do not, expect coordination cost (Conway's law).
- C4 (context, container, component, code), arc42 and ADRs describe an architecture; they are not styles. Use `engineering-docs-adr-runbooks`.
- Big ball of mud and distributed monolith (services that must be released together or share tables) are conditions to recognise and contain, never choices.

## Architecture styles

Every style an agent should know by name. Choose the simplest that meets a named requirement. This file: structure, domain, interfaces, services, data, platform. [architecture-styles.md](architecture-styles.md): mobile and offline, deployment topology (active-passive, active-active, cells, stamps, edge), security (zero trust and others), AI and agents, blockchain. Read it when one of those is touched.

### Inside one application

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Modular monolith | default for a backend | modules own their tables and expose an interface; no cross-module table access; boundaries checked by a tool | parts need separate scaling, security or release |
| Monolith, single deploy | small product, one team | clear folders, one database | modules are already fought over |
| Layered (n-tier) | simple data-entry services; layers are logical, tiers are separate machines | calls go downwards only; no business rules in controllers | rules are complex, or most changes cut through every layer |
| Transaction script | few, short, separate operations | one procedure per operation, one transaction | rules are shared or grow |
| Domain model | rich rules and invariants | behaviour lives with the data it protects; persistence kept outside | simple data entry |
| Hexagonal (ports and adapters) | several real outside systems, or core rules to test alone | core imports no framework or driver; the core defines the ports | one database and little logic |
| Clean / onion | large, long-lived rules | dependencies point inwards only | small service; the mapping cost is never repaid |
| Domain-driven design (bounded contexts, aggregates) | complex domain with experts and its own language | one model per context, explicit context map; aggregate = consistency boundary | simple data entry |
| Vertical slices | many independent use cases | each slice holds its handler, rules and tests | heavy shared rules |
| Functional core, imperative shell | rules worth testing exhaustively | pure decisions inside, input and output at the edge | the work is almost all input and output |
| Microkernel (plug-in) | a stable core that others extend | small versioned plug-in contract; the core works with none | no third party or variant exists |
| Pipes and filters | staged processing of data | stages independent, typed and restartable | stages share much state |
| Blackboard | many specialists improve one shared solution | controlled writes, clear stop condition | a fixed sequence solves it |
| Rule engine | rules change often, by non-developers | versioned, tested, explainable rules | a few stable rules |
| Interpreter, domain-specific language | users express many variants themselves | bounded, sandboxed, versioned language with good errors | configuration is enough |
| Reactive, event loop | many concurrent waits on input and output | never block the loop; bounded buffers, backpressure | work is mostly computation |
| Entity-component-system | games, simulation, many similar objects | data in components, behaviour in systems, stated update order | business applications |
| Batch processing | large scheduled volumes | checkpoints, idempotent, bounded windows | results are needed at once |

### Domain boundaries and relations between them

First sort subdomains: core (build with the most care), supporting (keep simple), generic (buy or reuse). Then name one relation for every pair of contexts that meet.

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Bounded context | one word means different things to different teams | one model and one language inside; explicit translation at the edge | one small team, one meaning |
| Partnership | two contexts succeed or fail together | joint planning, integration owned by both | one side can move alone |
| Shared kernel | a small model both must share exactly | keep it tiny; neither side changes it alone; shared tests | teams cannot coordinate releases |
| Customer-supplier | upstream agrees to serve downstream needs | downstream needs enter upstream planning; acceptance tests | upstream has no reason to cooperate |
| Conformist | upstream will not adapt and its model is good enough | adopt the model knowingly, record it | its model would damage the core domain |
| Anti-corruption layer | a legacy or outside model must not leak in | translation in one place, owned downstream, tested | the models match |
| Open-host service | many consumers of one context | one stable, versioned protocol for all | one consumer |
| Published language | contexts exchange data in a shared format | documented, versioned schema; prefer an existing standard | one private pair |
| Separate ways | integration costs more than it returns | accept duplication, no hidden link | a real shared process exists |

### User interfaces

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| MVC | server-rendered or classic UI frameworks | thin controllers, no logic in views | the framework uses another model |
| MVP | UI logic tested without the view (passive view, or supervising controller with simple binding) | presenter knows a view interface | components already separate it |
| MVVM (presentation model) | data-binding platforms (mobile, desktop) | view model has no view reference | no binding |
| Unidirectional data flow (Flux, Redux, MVI) | complex shared client state | one direction, pure updates, effects kept apart | server state, or local state is enough |
| VIPER, clean UI | very large native apps with many teams | view, interactor, presenter, entity, router; plain data between them | small screens; many files for little logic |
| Coordinator, router | navigation flows reused or tested apart | screens do not know the next screen | a few fixed routes |
| Component-based, feature-based | web and mobile clients | feature owns UI, state and data access; primitives stay pure | a few pages |
| Feature-sliced | large frontends that need enforced imports | layers, slices, segments; import only from lower layers, never from a sibling slice | small application |
| Atomic design | design systems | atoms, molecules, organisms, templates, pages; tokens beneath (`design-tokens-pipeline`) | no shared library; arguments about labels |
| Multi-page, server-rendered | content, forms, search visibility | enhance progressively; works before scripts load | rich offline interaction |
| Single-page application | application behind a login, long sessions | code splitting, server-state cache, deep links, focus handling | content sites; slow devices |
| Hypermedia, HTML over the wire | server-rich applications with modest interaction | server returns fragments; addresses stay meaningful | offline or heavy client state |
| Static generation, incremental regeneration | content read much more than changed | rebuild trigger, stated staleness | per-user pages |
| Islands / static first | content sites | interactive or personal parts only where needed, each loads alone | application-like screens |
| Server components | data-heavy screens with little client code | server code holds data access; client boundary small; authorise on the server | the framework does not support them; mostly interactive client state (static hosting works when rendered at build time) |
| Server-driven UI | UI changes without app release | versioned component contract, fallbacks | stable screens |
| Micro-frontends | separate teams release parts of one site | shared shell, contracts and design system; run-time integration, size budget | one team; build-time coupling that forces joint releases |

### Across services

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Client-server | almost every networked product | server owns the truth, clients are untrusted | offline-only |
| REST and hypermedia resource style | public and general interfaces | uniform methods, cacheable, stateless (`openapi-asyncapi-contracts`) | streaming or chatty internal calls |
| RPC, GraphQL | typed internal calls; clients choosing fields | versioned schema, deadlines; depth and cost limits for GraphQL | a simple public interface |
| Peer-to-peer | no central owner, local sync, collaboration | identity, conflict rules, discovery | a server is acceptable |
| Web-queue-worker | simple domain with some long or heavy work | stateless web and worker, queue between, outbox for writes | no long work |
| Service-oriented (SOA) | existing enterprise services to reuse | contracts owned by services, no logic in the bus | new small product |
| Service-based | a few coarse services, often one database | clear ownership in that database | one deploy is enough |
| Self-contained systems | several products or areas, each with its own UI, logic and data | asynchronous links, no shared business code, one team each | one area; strongly shared screens |
| Microservices | separate ownership, scaling or security need named by a requirement | one data owner each, versioned contracts, tracing, independent deploy | one team, unclear boundaries |
| Gateway / BFF | several clients or backends behind one edge | routing, auth check, limits, composition; owns no domain tables | one client and one backend |
| Event-driven (broker or mediator) | side effects that may happen later, many consumers | versioned events, idempotent consumers, dead-letter handling, replay; decide: notification or event-carried state | caller needs the result now |
| Orchestration / choreography | a process across services: orchestrate when the flow has many steps, branches or compensation; choreograph when few independent reactions follow | one owner of the flow, or events with clear owners and a trace | one service can do it |
| Durable workflow | long, multi-step work that must survive failure | deterministic workflow code, idempotent activities, versioning, timeouts | one transaction or a short job |
| CQRS / read models | reads and writes differ strongly, projections, indexers | rebuildable read side, stated staleness | ordinary data entry |
| Event sourcing | history is the product (ledger, audit) | immutable events, snapshots, schema evolution, personal-data erasure plan | only an audit log is needed |
| Actor model | very many independent, stateful, concurrent entities | one mailbox each, no shared memory, supervision | little concurrency |
| Space-based | extreme, spiky concurrent load | in-memory grid, asynchronous persistence, collision rule | normal load; every write must be durable at once |
| Serverless functions | spiky or rare work | stateless, idempotent, bounded time, pooled connections | steady load, long jobs, strict low latency |
| Big compute | simulation, rendering, risk: many cores | independent tasks; tightly coupled ones need fast interconnect; checkpoints | one machine is enough |
| Multi-tenant (pool, silo, bridge) | one product, many customers: shared, dedicated, or a mix per part | enforced isolation (see Patterns by problem), noisy-neighbour limits | single customer |
| Strangler / branch by abstraction | replacing a running system | route by route, comparison before cutover, removal date | small enough to replace at once |

### Data and analytics

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Shared database | one deploy unit, or a stated temporary step | one writer per table, schema grants | teams release separately |
| Database per service | independent release and scaling | no reads of another's tables; API, event or replica instead | joins and transactions dominate |
| Polyglot persistence | access patterns differ sharply | one owner and one source of truth per fact | one relational database does it |
| Streaming (Kappa) | one code path for live and replayed data | replayable log kept long enough, idempotent processing, switch output after replay | batch is enough |
| Lambda architecture | separate batch and speed layers are required | one definition of each metric | two code paths can be avoided |
| Warehouse, lake, lakehouse | analytics over many sources: modelled and governed; raw and cheap; or open tables with transactions over a lake | owned schemas, quality checks, lineage | one operational database answers it |
| Medallion | staged quality in a lake or lakehouse: raw, validated, business-ready | keep raw history; never ingest straight into the validated layer | small data; one clean source |
| Data mesh | many domains own data products | data as a product, self-serve platform, federated governance, domain ownership | one data team |
| Data fabric, virtualisation | query many stores without copying | metadata, access policy, limits on remote cost | heavy repeated queries |
| Feature store, vector index | model features or similarity search shared by uses | rebuildable from the source, versioned, access checks | one model or small text |

### Infrastructure and platform

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Infrastructure as code, immutable infrastructure | all managed infrastructure | reviewed plans, digests, drift detection; replace, do not patch | throw-away experiments |
| GitOps | declarative targets with a reconciler | desired state declarative, versioned, pulled and continuously reconciled; secrets kept out | nothing pulls or reconciles: call it a pipeline |
| Containers with an orchestrator | several services, rolling releases, scaling | health, limits, least privilege (`kubernetes-deployment`) | a managed runtime is enough |
| Sidecar, ambassador | shared network or agent concern outside the app | separate lifecycle and limits | a library is simpler |
| Service mesh | many services need uniform network policy | platform owns it; choose per-workload proxies (isolation, features) or shared node proxies (cost) | few services |
| Operator | running a stateful system needs repeated expert steps | custom resource, idempotent control loop, safe delete and upgrade | a managed service or chart does it |
| Control plane / data plane | many managed instances | the data plane keeps working without the control plane | one instance |
| Platform engineering | several teams repeat the same setup | platform as a product: self-service golden paths, optional, secure by default | one team; a mandate without users |

## Principles

Code-level principles belong to `software-engineering-principles`. Edge validation and the error shape belong to `engineering-contract`.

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
| Consumer needs another context's data | API call with timeout; event-carried copy; read replica or view owned by the source; composition in a BFF |
| Large or slow payload in messages | claim check; stream; object storage link |
| Long request from a client | asynchronous request-reply with status; webhook; server-sent events |
| Order within a group | partition key; sequential convoy; version check in the consumer |
| Reads too slow | index first; cache; materialized view; replica; search index |
| One node not enough for data | archive, partition by time, replica; then shard by a key that fits the queries |
| Concurrent edits | optimistic version; unique constraint; short lock; single writer; CRDT when merging is correct |
| Multi-tenancy | row-level with enforced policy; schema per tenant; database per tenant (isolation against cost) |
| Schema or API change | expand, migrate, contract; tolerant reader; versioned contract |
| Replace a legacy part | strangler; branch by abstraction; parallel run with comparison; anti-corruption layer |
| Upload or download of large files | short-lived signed link; quarantine and scan before use |
| Limit blast radius | bulkhead; cells; stamps; separate accounts; staged release |
| Service discovery and configuration | platform DNS; registry; external configuration with versions |
| Safe release | flag; canary; blue/green; promote one verified digest |

## Starting points by area

| Area | Usual start | Decide deliberately |
|---|---|---|
| Backend APIs (`nestjs-api-bootstrap`, `bun-elysia-api-bootstrap`, `python-fastapi-pydantic-bootstrap`, `go-service-bootstrap`) | modular monolith, middleware chain, validation at the edge | hexagonal, repository |
| Gateway and BFF (`elysia-api-gateway-bootstrap`, `gateway-graphql-mobile-bff`) | proxy with composition, timeouts, limits | whether a gateway is needed at all |
| Web and mobile (`nextjs-web-bootstrap`, `react-vite-spa-bootstrap`, `angular-web-bootstrap`, `react-native-expo-bootstrap`, `flutter-mobile-bootstrap`) | feature folders, generated API client, server state cache; UI and data layers on mobile | global client state, rendering mode, offline-first, micro-frontends |
| Design system | tokens, headless behaviour, compound components | own library or existing one |
| Data and migrations (`postgresql-migrations-orm`, `mongodb-migrations-seeding`) | one owner per table, constraints in the database, expand and contract | store type, tenancy, sharding |
| Workers and events (`async-queue-workflow-service`, `blockchain-ingestion-worker`) | idempotent consumer, outbox, checkpoint, dead-letter queue | broker, workflow engine, ordering |
| Platform services (notifications, billing, media, search, audit) | provider API behind one module; webhook idempotency; ledger for money | build or buy |
| Auth (`identity-provider-auth-contract`) | outside identity provider, gateway check plus service check | token model, tenancy, policy engine |
| Data and analytics | operational database plus views; then a warehouse with owned schemas | streaming, lakehouse, mesh |
| Disaster recovery (`backup-restore-disaster-recovery`) | multi-zone plus tested restore | standby level, multi-region |
| Infrastructure and CI | immutable artefact by digest, least privilege, one gate (`scripts/verify.sh`) | platform, state layout |
| Observability | open telemetry protocol, RED and USE metrics, symptom alerts | vendor, sampling |
| Input validation and logging (`schema-validation-zod-joi`, `structured-logging-pino-winston`) | parse at the boundary; one small port, one library behind it | which library, strictness of existing boundaries |
| Testing | many fast tests near the code, real dependencies at the edge, few end-to-end | level per risk |
| Smart contracts | small on-chain core, checks-effects-interactions, pull payments, two-step ownership | upgradeability, custody, oracle, chain and layer |
| AI agents | single call or fixed workflow first; least privilege, sandbox, human approval for effects, untrusted input kept as data | autonomy, model, memory |

## Sources

Read on 2026-11-30 and restated in our own words. Other rows rest on common industry knowledge; check the current documentation before relying on a detail.

- Styles: [Azure styles](https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/), [Azure cloud patterns](https://learn.microsoft.com/en-us/azure/architecture/patterns/), [AWS cloud design patterns](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/introduction.html), [microservices.io](https://microservices.io/patterns/index.html), [self-contained systems](https://scs-architecture.org/), [Fowler on events](https://martinfowler.com/articles/201701-event-driven.html), [strangler fig](https://martinfowler.com/bliki/StranglerFigApplication.html), [durable execution](https://docs.temporal.io/workflow-execution). Style list of Richards and Ford, seen through [the author's page](https://nealford.com/books/SAF2e.html) in search results only.
- Domain: [context mapping](https://github.com/ddd-crew/context-mapping).
- Interfaces: [Fowler on UI architectures](https://martinfowler.com/eaaDev/uiArchs.html), [micro frontends](https://martinfowler.com/articles/micro-frontends.html), [VIPER](https://www.objc.io/issues/13-architecture/viper/), [feature-sliced design](https://feature-sliced.design/docs/get-started/overview), [atomic design](https://atomicdesign.bradfrost.com/chapter-2/), [islands](https://docs.astro.build/en/concepts/islands/), [server components](https://react.dev/reference/rsc/server-components).
- Data: [Lambda and Kappa](https://www.oreilly.com/radar/questioning-the-lambda-architecture/), [medallion](https://docs.databricks.com/aws/en/lakehouse/medallion), [data mesh](https://martinfowler.com/articles/data-mesh-principles.html).
- Platform: [silo, pool, bridge](https://docs.aws.amazon.com/wellarchitected/latest/saas-lens/silo-pool-and-bridge-models.html), [GitOps](https://opengitops.dev/), [operator](https://kubernetes.io/docs/concepts/extend-kubernetes/operator/), [mesh modes](https://istio.io/latest/docs/overview/dataplane-modes/), [platforms](https://tag-app-delivery.cncf.io/whitepapers/platforms/).
- Description: [C4](https://c4model.com/diagrams), [arc42](https://docs.arc42.org/home/).
