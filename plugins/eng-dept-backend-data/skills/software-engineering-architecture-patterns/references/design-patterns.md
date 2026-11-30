# Design patterns

All 23 classic patterns (Gamma, Helm, Johnson, Vlissides), then the families used most today. Pick by the problem, then check "Avoid when": a plain function, a map or a language feature is often enough. Modern languages build some of these in; using the built-in form is still using the pattern.

## Creational

| Pattern | Problem it solves | Use when | Avoid when |
|---|---|---|---|
| Singleton | exactly one shared instance | one stateless or thread-safe resource per process: connection pool, tracer, configuration | it holds mutable global state, or tests need a fresh copy; pass one instance in instead |
| Factory Method | a subtype decides which object is created | a framework or base flow needs an object whose type varies by subtype | a plain function taking the type is enough |
| Abstract Factory | create matching families of objects | a whole set must change together: per provider, network, theme or platform | there is one family, or the parts vary independently |
| Builder | build a complex object step by step | many optional parts, order or validation before the object is usable | named options or an object literal reads well |
| Prototype | create by copying an existing object | creation is costly, or templates and presets are cloned and changed | deep copies are unclear, or construction is cheap |

## Structural

| Pattern | Problem it solves | Use when | Avoid when |
|---|---|---|---|
| Adapter | an interface does not match what the code needs | an outside SDK, API or legacy module must fit our own interface | you own both sides: change the interface |
| Bridge | abstraction and implementation vary independently | two dimensions would multiply classes, such as message kind by channel | only one side varies |
| Composite | treat one item and a group alike | trees: menus, file systems, UI, organisation or rule trees | the structure is flat |
| Decorator | add behaviour without changing the object | caching, logging, retries, metrics around one interface, in any order | order matters in hidden ways, or one fixed combination exists |
| Facade | one simple entry to a complex subsystem | callers need a few common operations from many parts | it becomes a place where everything is added |
| Flyweight | share common state among very many objects | measured memory pressure from many similar objects | memory has not been measured |
| Proxy | stand in for an object and control access | lazy loading, access checks, remote calls, caching, rate limits | it hides a remote call the caller must know about |

## Behavioral

| Pattern | Problem it solves | Use when | Avoid when |
|---|---|---|---|
| Chain of Responsibility | pass a request along until handled | middleware: request id, authentication, limits, validation, handler | exactly one known handler exists |
| Command | an action as an object | queues, retries, audit, undo, scheduling | a direct call is enough |
| Interpreter | evaluate sentences of a small language | a stable, small rule or filter language | an existing language or parser library fits; never evaluate untrusted input as code |
| Iterator | walk a collection without exposing its form | streams, pages, large results; prefer the language's own iterators and generators | the built-in loop already does it |
| Mediator | many objects talk through one coordinator | many-to-many interaction: dialogs, workflows, chat rooms | it would hold all the logic |
| Memento | capture and restore state | undo, drafts, checkpoints | snapshots are large or hold secrets; events or a version column may fit |
| Observer | notify many about a change | in-process events, UI state, subscriptions | delivery must survive a crash: use an outbox and a broker |
| State | behaviour changes with an explicit state | lifecycles: order, payment, deployment; illegal transitions must be impossible | two states and one condition |
| Strategy | choose an algorithm at run time | pricing, routing, authentication, fees, eviction | one algorithm; a function parameter is often enough |
| Template Method | fixed steps, some filled in by subtypes | a set workflow such as a migration or import with varying steps | composition with functions is clearer |
| Visitor | add operations to a stable set of types | syntax trees, document or rule trees with many operations | types change often; pattern matching may fit |

## Application and data

| Pattern | Use when | Avoid when |
|---|---|---|
| Dependency Injection | code needs a replaceable or testable collaborator | nothing would ever replace it |
| Repository | storage varies, or rules need isolation from queries | it only forwards to an ORM |
| Unit of Work | several changes must commit together | one statement |
| Data Mapper | domain and tables differ | they are the same shape |
| Active Record | simple data entry close to the table | rich rules or several stores |
| Data Transfer Object | a shape crosses a boundary | inside one module |
| Specification | rules are combined and reused as conditions | one condition |
| Null Object | a safe default avoids repeated checks | absence must be handled or reported |
| Object Pool | creation is costly and measured | the platform already pools |
| Anti-Corruption Layer | an outside model would leak into ours | the models match |
| Registry, Plug-in | others add behaviour without editing the core | one known set |

## Distributed systems and resilience

| Pattern | Use when | Avoid when |
|---|---|---|
| Transactional Outbox | state and an event must not diverge | no event is published |
| Change Data Capture | events come from an existing database | you can write an outbox |
| Saga, with compensation | a business step spans services | one transaction can cover it |
| Idempotency Key | retries, webhooks, jobs, payments (`idempotency-durable-operations`) | the operation is naturally idempotent |
| Retry with backoff and jitter | a transient failure of an idempotent call | not idempotent, or several layers retry |
| Timeout | every remote call | never |
| Circuit Breaker | a dependency fails for a while | failures are rare and quick |
| Bulkhead | one tenant or call must not use all resources | one uniform load |
| Rate Limiting, Load Shedding, Backpressure | load can exceed capacity | capacity is bounded elsewhere |
| Dead-Letter Queue, Checkpoint | messages can be poisonous, or work is long | short work that may be lost |
| Competing Consumers | queue work must scale out | strict global order |
| Publish-Subscribe | several independent consumers | the caller needs the result now |
| Materialized View | reads need another shape | staleness is not acceptable |
| Sharding, Replication | one node is not enough, measured | it still is |
| Leader Election, Lease | exactly one worker may act | work can be partitioned |
| Sidecar, Ambassador | cross-cutting network concerns outside the app | a library is simpler |
| Health Check, Liveness and Readiness | every service (`engineering-contract`) | never |
| Cache-Aside, Write-Through | measured slow or costly reads | stale data is harmful |

## Frontend and mobile

| Pattern | Use when | Avoid when |
|---|---|---|
| Container and Presentational, Server and Client Components | separate data from rendering | a trivial component |
| Compound Components, Headless UI | flexible, accessible components | one fixed layout |
| Hooks, Composables | shared stateful behaviour | one caller |
| Provider, Context | a value many levels need | frequent updates cause wide rendering |
| Optimistic Update with rollback | fast feedback, rare failure | money or irreversible effects |
| Normalized Cache, Server-State Cache | the same data on many screens | one screen |
| Virtualized List | long lists, measured | short lists |

## Smart contracts

| Pattern | Use when | Avoid when |
|---|---|---|
| Checks-Effects-Interactions | any external call | never |
| Pull Payments | paying others | never push in loops |
| Access Control, Two-Step Ownership, Timelock, Multisig | privileged actions | never a single key in production |
| Pausable, Emergency Stop | a fault must be contained | unpause has no governance |
| Upgradeable Proxy | upgrades are a stated requirement | immutable is acceptable |
| Commit-Reveal | values must stay hidden until a deadline | no front-running risk |
