# Integration and distributed patterns

Part of the [design patterns](design-patterns.md). First ask whether the parts can stay in one process and one transaction; most rows below are the price of not doing so. Combine deliberately: retry with circuit breaker, load leveling with competing consumers, saga with compensation, outbox with idempotent consumer.

## Integration styles and messaging basics (Hohpe, Woolf)

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| File Transfer | systems exchange data in bulk | partners, batches | fresh data is needed |
| Shared Database | systems need the same data at once | one owner controls all users of it | separate ownership |
| Domain-Specific Protocol | a field has its own standard (mail, media streaming) | the standard fits | a general protocol is enough |
| Remote Procedure Invocation | call another system's function | the caller needs the answer now | long work, or the callee may be down |
| Messaging | exchange without both being up | later effects, uneven load | an immediate answer is required |
| Message Channel, Message Endpoint | connect application and broker | any messaging | in-process: function or event |
| Point-to-Point Channel | exactly one receiver handles a message | work queues | several consumers need it |
| Publish-Subscribe Channel | several independent receivers | events | one receiver |
| Datatype Channel | the receiver must know the type | one type per channel | a typed envelope does it |
| Invalid Message Channel | a message makes no sense | untrusted or versioned producers | the broker dead-letters such messages with a reason |
| Dead Letter Channel | a message cannot be delivered or processed | every durable queue; alert and replay | loss is acceptable |
| Guaranteed Delivery | broker or node fails | loss matters | it adds latency and is not needed |
| Channel Adapter | an application has no messaging support | legacy, third party | you can change the application |
| Messaging Bridge | two brokers must exchange | migration, two platforms | one broker is enough |
| Message Bus | many applications share commands and formats | stable canonical set | it would hold business logic |
| Messaging Gateway | broker code spreads through the application | one module owns sending and receiving | one call site |
| Messaging Mapper | domain objects and message formats must not know each other | separate mapping unit | a plain serialisable type |

## Message construction and transformation

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Command Message, Document Message, Event Message | intent is unclear | say whether it orders, carries data, or reports; one intent each | the channel or type name already says it |
| Request-Reply, Return Address | an answer over messaging | asynchronous callers | a direct call fits |
| Asynchronous Request-Reply (polling) | slow work behind a client request | accepted response plus status address | work is quick |
| Correlation Identifier | match replies and trace | every request-reply and log line | trace context already carries it |
| Message Sequence | data exceeds one message | split with order and size | Claim Check |
| Message Expiration | stale messages do harm | prices, one-time codes | all must be processed |
| Format Indicator, Tolerant Reader | formats change | version field; read only what is needed | one deploy unit |
| Message Translator, Normalizer | formats differ | one internal form from many | same format |
| Canonical Data Model | many pairs of translations | several systems | two systems, or it becomes everyone's model |
| Envelope Wrapper | transport needs extra fields | headers, signatures | broker headers do it |
| Content Enricher, Content Filter | message lacks or exceeds needed data | look up, or drop sensitive fields | the sender can do it |
| Claim Check | payload is too large for the bus | store it, send a reference | small payload |

## Routing and endpoints

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Pipes and Filters | complex processing needs independent steps | staged work | steps share much state |
| Message Router | a step must not know the next one | routing kept outside the steps | one fixed next step |
| Content-Based Router, Message Filter | destination depends on content | few clear rules | subscriptions do it |
| Dynamic Router, Recipient List | destinations change | registered receivers | fixed ones |
| Splitter, Aggregator | a message holds parts, or parts form one | batch lines; define completeness and timeout | handled together |
| Scatter-Gather, Composed Message Processor | ask several, combine | quotes, search; partial results allowed | one source |
| Resequencer, Sequential Convoy | order matters | order per key | messages are independent |
| Routing Slip | steps vary per message | known at the start | fixed steps |
| Process Manager | the next step depends on results | long workflows | Routing Slip or plain code |
| Message Broker | sender and receiver must not know each other | many routes | two systems |
| Polling Consumer, Event-Driven Consumer | who sets the pace | poll (with delay) to control load; push for latency | the client library already decides |
| Competing Consumers | one consumer is too slow | scale out | strict global order |
| Message Dispatcher, Selective Consumer | spread or pick messages in one client | in-process workers, priorities | separate channels are clearer |
| Durable Subscriber | subscriber is sometimes off | must not miss events | live data only |
| Idempotent Receiver / Consumer | duplicates arrive | every at-least-once consumer (`idempotency-durable-operations`) | naturally idempotent |
| Transactional Client | receive, write and send must agree | one broker transaction | it spans a database: outbox |
| Service Activator | one service, several transports | HTTP and messages | one transport |
| Control Bus, Wire Tap, Message History, Message Store, Test Message, Channel Purger, Detour, Smart Proxy | operate and inspect a messaging system | as operations need | tracing already shows it |

## Data across services

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Database per Service | services coupled by tables | separate ownership | modules in one database |
| Transactional Outbox | state and event diverge | database write plus message; relay may send twice | no event |
| Transaction Log Tailing (Change Data Capture), Polling Publisher | move outbox rows to the broker | log access, or a simple poll | no outbox, or the broker shares the transaction |
| Saga (Orchestration or Choreography) | a business step spans services | local transactions with compensation; plan for missing isolation | one transaction can cover it |
| Compensating Transaction | undo completed steps | reversible effects | irreversible effects: confirm first |
| CQRS | read and write models differ strongly | a bounded part of a complex domain | most systems: it adds risk and staleness |
| Event Sourcing | history is the truth | ledger, audit, replay | an audit log is enough |
| Materialized View, Command-side Replica, Index Table | reads need another shape or key | projections, rebuildable | staleness is harmful |
| API Composition | a query spans services | few sources, small joins | large joins: view |
| Sharding (Fixed Partitions, Key-Range Partitions) | one node is not enough | measured; stable key; fixed partitions ease resizing, ranges serve range queries | vertical growth or replicas are enough |
| Cache-Aside | slow repeated reads | measured; expiry and invalidation defined | stale data is harmful |
| Two-Phase Commit | atomic change on several resources | all support it and latency is fine | a participant does not support it: saga, outbox |

## Resilience and load

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Timeout, Deadline | callers wait forever | every remote call | the call is local and cannot block |
| Retry with backoff and jitter | transient failure | idempotent call, one layer, capped | several layers retry: load multiplies |
| Circuit Breaker | a failing dependency is called again and again | failures last | rare, quick failures; it adds modes that are hard to test |
| Bulkhead | one load uses all resources | tenants, dependencies | one uniform load |
| Throttling, Rate Limiting | consumers exceed capacity or a provider's limit | per tenant or client | capacity is bounded elsewhere |
| Load Shedding | overload makes all requests fail | reject early, cheap work first | demand is bounded |
| Queue-Based Load Leveling, Backpressure | bursts | bounded queue | the caller needs the result now |
| Priority Queue | urgent work waits | clear classes, no starvation | one class |
| Fallback, Graceful Degradation | a part is down | stated, tested reduced mode | it hides wrong data |
| Health Endpoint Monitoring | unknown state | every service (`engineering-contract`) | no long-running process: use job results |
| Scheduler Agent Supervisor | coordinate remote steps and recover | long distributed actions | a workflow engine |

## Coordination

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Leader Election, Leader and Followers | one instance must act | no database lock fits | work can be partitioned |
| Lease | an owner may fail while holding a resource | time-limited, renewed ownership | one process |
| Fencing Token (Kleppmann), Generation Clock | a paused old owner writes late | the resource rejects a lower token or generation | the resource cannot check it: use a conditional write |
| Heartbeat | detect failed nodes | clusters | platform does it |
| Majority Quorum, Consensus (Paxos, Replicated Log) | nodes must agree | through a proven product, not your own code | one node or one database decides |
| Write-Ahead Log, Segmented Log | survive a crash | storage engines | a database has it |
| Version Vector | detect whether updates are ordered or concurrent | multi-writer replication; conflicts must be seen and resolved | one writer: version number |
| Lamport Clock, Hybrid Clock | order events consistently with causality | one agreed order is enough; hybrid keeps it near wall time | conflicts must be detected: it gives concurrent events an arbitrary order |
| Clock-Bound Wait | node clocks differ | wait out the uncertainty before reading or writing by time | no ordering by wall time |
| Versioned Value, Follower Reads | read load or history | keep versions; read from replicas | latest value is required |
| State Watch, Request Waiting List, Single-Socket Channel, High-Water Mark, Low-Water Mark, Consistent Core, Emergent Leader | parts of replicated systems | building or judging such a system | a product hides them |
| Gossip Dissemination | spread state in large clusters | many nodes | small set |
| Request Batch, Request Pipeline | many small remote calls | measured | latency of a single call matters most |

## Edge, deployment and evolution

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Decompose by Business Capability, by Subdomain; Service per Team; Self-contained Service | where to cut services | ownership needs a cut; serve requests without waiting for others | modules in one deploy are enough |
| API Gateway (Routing, Aggregation, Offloading) | clients must know every service | several services | one backend |
| Backend for Frontend | clients need different shapes | distinct client types | one client |
| Anti-Corruption Layer | legacy model leaks in | different models | same model |
| Strangler Fig, Branch by Abstraction | replace a running system | route by route; removal date | small enough to replace at once |
| Sidecar, Ambassador | shared network concerns outside the app | several languages | a library is simpler |
| Service Discovery: Client-side, Server-side, Service Registry, Self Registration, Third-party Registration | addresses change | dynamic instances | platform DNS |
| External Configuration Store | configuration differs per environment | many services | environment variables |
| Microservice Chassis, Service Template | each service repeats cross-cutting set-up | several services; chassis updates centrally, template is copied | one service |
| Federated Identity, Access Token | identity in each service | outside provider, signed token | one internal tool |
| Gatekeeper, Quarantine | unsafe input or artefacts reach the core | validate at the edge | artefacts come from your own verified pipeline |
| Valet Key | large transfers through the server | short-lived, narrow direct access | small files |
| Static Content Hosting | servers deliver fixed files | assets | content is per user |
| Deployment Stamps, Geode | blast radius, distance | scale units, regions | one region |
| Compute Resource Consolidation | idle units cost money | similar lifecycles | isolation is needed |
| Service Instance per Host, VM or Container; Multiple Instances per Host; Serverless; Deployment Platform | how to run instances | choose by isolation, density and effort | the platform is already given |
| Page Fragment Composition (server), UI Composition (client) | a screen needs several services | teams own parts of the screen | one BFF composes it |
| Log Aggregation, Distributed Tracing, Metrics, Exception Tracking, Audit Logging, Log Deployments and Changes | behaviour is invisible | every distributed system | one local process: plain logs and error reports |

## Build and delivery

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Build once, promote by digest | a rebuild ships something untested | every environment gets the same verified artefact; configuration outside it | stores that must re-sign or rebuild: compare inputs and record both |
| Task dependency graph (DAG) | steps run in the wrong order or again without need | declared inputs, outputs and dependencies; parallel and cached | a few fixed steps in one script |
| Ratchet | an old practice cannot be removed at once | recorded count or list that may only shrink | it can be fixed now: forbid it |

## Agent orchestration

See [architecture-styles.md](architecture-styles.md).

## Sources

Opened 2026-11-30: https://www.enterpriseintegrationpatterns.com/patterns/messaging/toc.html ; https://learn.microsoft.com/en-us/azure/architecture/patterns/ ; https://microservices.io/patterns/index.html ; https://microservices.io/patterns/data/transactional-outbox.html ; https://microservices.io/patterns/data/saga.html ; https://martinfowler.com/articles/patterns-of-distributed-systems/ ; https://martinfowler.com/bliki/CQRS.html ; https://martinfowler.com/bliki/TolerantReader.html ; https://martinfowler.com/bliki/StranglerFigApplication.html ; https://martinfowler.com/bliki/BranchByAbstraction.html ; https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter ; https://builder.aws.com/content/3Eun1EEyX6p2e3VYNyRLSJzLuMV/using-load-shedding-to-avoid-overload ; https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html ; https://en.wikipedia.org/wiki/Version_vector ; https://en.wikipedia.org/wiki/Lamport_timestamp ; https://www.enterpriseintegrationpatterns.com/patterns/messaging/MessagingMapper.html ; https://continuousdelivery.com/implementing/patterns/ ; https://qntm.org/ratchet ; https://turborepo.dev/docs/core-concepts/package-and-task-graph
