# Design patterns

All 23 classic patterns (Gamma, Helm, Johnson, Vlissides), then the other established families inside one application. Pick by the problem, then check the last column: a plain function, a map or a language feature is often enough. Using the built-in form (iterator, closure, module) is still using the pattern; say so.

**Start from the code, not from this list:** [reuse-and-smells.md](reuse-and-smells.md) has the search to do before writing anything new, and maps what you see to a pattern. Other families: [integration and distributed systems](integration-patterns.md), [concurrency](concurrency-patterns.md), [anti-patterns](anti-patterns.md). Short code where it helps: [design-pattern-examples.md](design-pattern-examples.md).

## Creational

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Singleton | code keeps creating something that must exist once and be shared | a thread-safe or stateless client meant for reuse: connection pool, HTTP client, tracer, configuration; create it once in the composition root and inject it | it holds mutable global state or request data, or tests need a fresh copy. Simpler: singleton lifetime in the DI container, or one module-level instance |
| Factory Method | a base flow needs an object whose type a subtype decides | a framework or base class calls a creation step that variants override | no inheritance involved. Simpler: one factory function that takes the type |
| Abstract Factory | parts must come from one matching family | a whole set changes together: per provider, network, theme or platform | one family, or parts vary independently. Simpler: one object holding the matching constructors |
| Builder | building needs several steps, options or checks | many optional parts, ordered steps, or validation before the object is usable | named options or an object literal reads well |
| Prototype | make a new object by copying a configured one | presets and templates are cloned and changed, or set-up is costly | deep-copy rules are unclear, or construction is cheap. Simpler: spread or clone function |

## Structural

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Adapter | an existing interface does not match the one needed | an outside SDK, API or legacy module must fit our own interface | you own both sides: change the interface |
| Bridge | two dimensions that vary independently would multiply classes | message kind by channel, shape by renderer, report by output | only one side varies. Simpler: Strategy or one injected dependency |
| Composite | treat one item and a group alike | trees: menus, file systems, UI, organisation or rule trees | the structure is flat. Simpler: a list |
| Decorator | add behaviour without changing the object or its callers | caching, logging, retries, metrics around one interface, combined freely | results depend on a hidden order, or one fixed combination exists. Simpler: a wrapping function |
| Facade | a subsystem is hard to use correctly | callers repeat the same sequence of calls on many parts | it becomes the place where everything is added. Simpler: a module that exports few names |
| Flyweight | very many objects hold the same data | measured memory pressure; the shared part can be immutable | memory has not been measured. Simpler: intern or cache the shared value |
| Proxy | control access to an object behind the same interface | lazy loading, access checks, remote calls, caching, rate limits | it hides a remote call whose latency and failure the caller must handle |

## Behavioral

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Chain of Responsibility | several handlers may process a request, in order | middleware: request id, authentication, limits, validation, handler | exactly one known handler exists. Simpler: a direct call or a list of functions |
| Command | an action must be stored, queued, retried or undone | queues, audit, undo, scheduling, macros | it runs at once and is forgotten. Simpler: a function or closure |
| Interpreter | evaluate sentences of a small language | a stable, small rule or filter grammar, parsed and never executed as host code | an existing language or parser library fits |
| Iterator | walk a collection without exposing its form | pages, streams, large or lazy results | the built-in loop, iterator or generator already does it |
| Mediator | many objects refer to each other directly | many-to-many interaction: dialogs, forms, workflows, chat rooms | two or three collaborators, or it would hold all the logic |
| Memento | capture and restore state without exposing it | undo, drafts, checkpoints | snapshots are large or hold secrets. Simpler: immutable values, or a version column |
| Observer | several parts must react to a change | in-process events, UI state, subscriptions | delivery must survive a crash: outbox and broker. One listener: a callback |
| State | behaviour depends on a lifecycle stage | order, payment, deployment; illegal transitions must be impossible | few states that rarely change. Simpler: a transition table or discriminated union |
| Strategy | one of several algorithms is chosen at run time | pricing, routing, authentication, fees, eviction | one algorithm. Simpler: pass a function, or a map from key to function |
| Template Method | fixed steps, some of which vary | a framework base class with a set workflow and hooks | subclasses would break the base contract. Simpler: a function that takes the varying steps |
| Visitor | many operations over a stable set of types | syntax trees, document or rule trees | types change often. Simpler: discriminated union with an exhaustive switch |

## Wiring and object collaboration

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Dependency Injection | a unit builds its own collaborators, so they cannot be shared or replaced | a client, clock, store or policy is shared, replaceable or faked in tests | pure helpers. Simpler: a parameter; no container needed |
| Composition Root | object creation is spread everywhere | one place at start-up wires the application | a script |
| Inversion of Control | shared flow is copied by each caller | a framework owns the flow and calls your code | a library call is enough |
| Scoped lifetime (transient, scoped, singleton) | instances live too long or too short | per-request state next to shared clients; do not inject scoped into singleton | everything is stateless: one lifetime is enough |
| Service Locator | code asks a global for what it needs | the platform creates the object and cannot inject (an anti-pattern to many authors; others accept it in a closed application) | Dependency Injection is possible: the locator hides dependencies and moves errors to run time |
| Lazy Initialization | costly set-up may not be needed | rarely used, costly resources | start-up failure should be seen early; see Double-Checked Locking |
| Object Pool | creation is costly and instances can be reused | connections, threads, buffers; measured | the driver or runtime already pools; objects need heavy reset |
| Registry (Fowler) | code must find a common object or service it was not given | a well-known object to look it up; last resort when passing it is impractical | it can be injected; it is global state, and as a habit a Service Locator |
| Handler Registry | a growing switch finds a handler by key | handlers register under a key, resolved in one place | few fixed cases: a plain map |
| Plugin | choose or add implementations without editing the core | linked by configuration; extension points for others | one known implementation |
| Null Object, Special Case | the same absence check is repeated | a safe default behaviour exists | absence must be handled or reported |
| Delegation | reuse behaviour without inheriting | one part forwards work to another | forwarding is all it does (middle man) |
| Mixin, Trait | share small behaviours across unrelated types | the language supports it and parts do not conflict | hidden state or name clashes. Simpler: functions |
| Fluent Interface | a chain of settings reads better than arguments | queries, test data, builders | ordinary calls; debugging matters more |
| Specification | rules are combined and reused as conditions | selection and validation share rules | one condition |

## Enterprise application and data (Fowler)

Transaction Script, Domain Model and Model View Controller are styles: see [catalog.md](catalog.md).

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Table Module | one unit handles the rules for a table | record-set platforms | each row has its own behaviour |
| Service Layer | several clients need the same operations | one boundary for API, jobs and CLI | it only forwards calls |
| Active Record | row with its own persistence and rules | simple data entry close to the table | rich rules or several stores |
| Data Mapper | keep domain and tables independent | their shapes differ | same shape |
| Table Data Gateway, Row Data Gateway | SQL scattered through code | one place for access to a table or a row | an ORM already gives it |
| Repository | domain code reads storage like a collection | rules need isolation from queries, or storage varies | it only forwards to an ORM |
| Query Object | queries are built in many places | filters combine dynamically | one fixed query |
| Unit of Work | several changes must be written together | a business operation touches many objects | one statement, or the ORM session already is one |
| Identity Map | the same row is loaded as several objects | object identity matters in a session | the ORM has it |
| Lazy Load | related data is often not needed | large, rarely used parts | it causes N+1 queries: load explicitly |
| Data Transfer Object | many small calls across a process boundary | a shape crosses a boundary | inside one module |
| Remote Facade | fine-grained objects are slow over a network | coarse operations for remote callers | in-process calls |
| Gateway | access to an outside system is scattered | one object per external system | the provider's client already is that one object, and nothing needs replacing |
| Optimistic Offline Lock | lost updates between users | conflicts are rare: version check on write | conflicts are common or costly to redo |
| Pessimistic Offline Lock | conflicts are common or expensive | exclusive edit with expiry | it blocks others for long |
| Coarse-Grained Lock | related objects must be locked together | one version per aggregate | parts change independently |
| Implicit Lock | a forgotten lock breaks the scheme | framework or base layer takes offline locks | no offline locking is used |
| Embedded Value | a small object does not need a table | Value Object as columns of its owner | it has identity, or there are many per owner |
| Serialized LOB | an object graph is stored as one field | opaque, always read whole | parts are queried, joined or constrained |
| Single Table Inheritance | one table for a type tree, no joins | subtypes add few columns; queries span types | many empty columns, or per-subtype NOT NULL rules |
| Class Table Inheritance | one table per class, no duplicate columns | shared part is large and queried alone | every read needs several joins |
| Concrete Table Inheritance | one table per concrete class, each complete | subtypes are read separately; few queries span them | queries span types (unions), or foreign keys point to the supertype |
| Inheritance Mappers | mapping code for a type tree is repeated | a mapper hierarchy mirrors it | the ORM maps it |
| Identity Field | link an object to its row | any mapped object with identity | Value Objects: use Embedded Value |
| Foreign Key Mapping | reference between objects | one-to-one, one-to-many | many-to-many: Association Table Mapping |
| Association Table Mapping | many-to-many references | link table | one-to-many, or the link has behaviour: make it an entity |
| Dependent Mapping | a child has no life of its own | the parent's mapper stores it | others refer to the child |
| Metadata Mapping | mapping code is repetitive | describe it as data or annotations; most ORMs do | a few simple mappings |
| Mapper | two independent parts must exchange data | neither may depend on the other | one may depend on the other: Gateway |
| Record Set | pass table-shaped data around | platform tools work on it | typed objects are wanted |
| Client Session State, Server Session State, Database Session State | where conversation state lives | choose by size, secrecy and scaling | the request can carry all it needs |
| Front Controller, Page Controller, Application Controller | shared request handling; one page; complex navigation, in that order | no framework router | the framework router does it |
| Template View, Transform View, Two Step View | turn data into markup: markers in a page; element by element; logical page first | server-rendered markup | a component framework already does it |
| Separated Interface | a package must not depend on an implementation | real boundary | one implementation and no boundary |
| Layer Supertype | all types of a layer share code | small common code | it grows: use composition |
| Service Stub | an outside service blocks tests | tests and development | a sandbox exists and is fast |

## Domain-driven (tactical)

Bounded contexts and the relations between them (shared kernel, anti-corruption layer and others): [catalog.md](catalog.md).

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Entity | identity through change | customer, order | only its values matter |
| Value Object, Money | primitives with rules are repeated | money, date range, address; immutable, equal by value | a primitive without rules |
| Aggregate | keep a cluster of objects consistent | outside references go to the root; one transaction changes one aggregate | the rule can be a database constraint |
| Domain Service | an operation belongs to no single object | rules across objects | it would empty the objects of behaviour |
| Domain Event | something happened that others care about | side effects, audit, integration | one direct reaction |
| Factory | creating a valid aggregate is complex | complex creation rules | a constructor is enough |
| Side-Effect-Free Function | logic is hard to combine and test | calculations | an effect is the purpose |

## Functional equivalents

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Higher-Order Function | a class exists only to vary one step | Strategy, Template Method, Command | the variants carry state and several operations |
| Closure, Partial Application | pass fixed settings around | configured functions | hidden mutable state |
| Function Composition, Pipeline | nested or repeated steps | staged pure transforms | steps share state, or errors need branching |
| Option / Maybe | null checks are forgotten | absence is normal | the language's nullable type is checked by the compiler |
| Result / Either | expected failure hidden in exceptions | validation, parsing, remote calls: the caller must decide | bugs and broken invariants: throw; do not force it on every function |
| Algebraic data type, pattern matching | invalid combinations are possible | State, Visitor and Interpreter over a closed set | outsiders must add cases |
| Immutable data, reducer | shared state changes unseen | undo, UI state, event replay | measured hot path |
| Memoization | the same pure result is computed again | costly, pure, bounded keys | impure, or unbounded cache |
| Functional core, imperative shell | rules mixed with input and output | rules worth testing alone | thin data passing |

## Frontend and mobile

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Component composition, slots | props multiply for layout variants | children vary | one fixed layout |
| Container and Presentational; Server and Client Components | data and rendering are mixed | separate loading from display | a trivial component; a hook may do it |
| Compound Components | parts of one widget share state | tabs, menus, selects | one fixed layout |
| Headless Component | same behaviour, different look | shared logic and accessibility | one look |
| Custom Hook, Composable | the same stateful logic is copied | two or more components | one caller |
| Provider, Context | props pass through many levels | theme, user, locale, injected services | values that change often; pass props or children first |
| Higher-Order Component, Render Prop | share behaviour by wrapping | older code, libraries | hooks or composables fit |
| Store with Unidirectional Data Flow (Flux, Redux, Bloc) | shared client state changes from many places | complex shared state | local state or server cache is enough |
| ViewModel, State Holder | UI logic tied to the view lifecycle | mobile screens, data binding | stateless screens |
| Repository as single source of truth | several sources for the same data | offline and network data | one source |
| Server-State Cache, Normalized Cache | the same data is fetched by many screens | shared remote data | one screen |
| Optimistic Update with rollback | slow feedback | failure is rare and reversible | money or irreversible effects |
| Virtualized List | long lists render slowly | long lists, measured | short lists |
| Coordinator, Navigator | screens know each other | complex flows | framework routes are enough |
| Error Boundary, Skeleton, Suspense | one failure or wait blocks the page | independent parts | parts are useless alone: one boundary for the page |

## Testing

How many tests at which level (test pyramid) is in `software-engineering-principles`.

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Dummy, Stub, Spy, Mock, Fake (Test Double) | a real collaborator is slow, unsafe or not controllable | stub for inputs, spy or mock for calls, fake for a light working version | the real one is fast and safe, or the double would copy the implementation |
| Object Mother | common test objects are built repeatedly | a few named examples | many variations: Test Data Builder |
| Test Data Builder | tests repeat set-up with small differences | defaults with chainable overrides | one literal |
| Creation Method, Delegated Setup | set-up hides the point of the test | named helper makes a ready object | set-up is one line |
| Fresh Fixture, Shared Fixture | tests affect each other, or set-up is slow | fresh by default; shared only if read-only or reset | fresh: set-up is too slow; shared: any test changes it |
| Page Object, Screen Object | UI tests repeat selectors | several tests use one page or widget; keep assertions mostly outside | one test |
| Contract Test, Consumer-Driven Contract | a double drifts from the real service | services or providers change apart | one deploy unit |
| Service Component Test | whole-system tests are slow and unclear | one service alone, its dependencies doubled | the risk is in the integration itself |
| Parameterized Test | the same test body is copied | same behaviour, many inputs | cases assert different things |
| Hermetic Test | results depend on network, time or other tests | the test owns and starts all it needs | the purpose is to check the real outside system |
| Characterization Test, Golden Master | untested code must change | before refactoring legacy | behaviour is specified: write that test |

## Smart contracts

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Checks-Effects-Interactions | reentrancy through external calls | every function with an external call | the function makes no external call |
| Reentrancy Guard | reentrancy across functions | in addition to the ordering above | the ordering above already covers it; it does not replace that ordering |
| Pull Payments (Withdrawal) | one failing receiver blocks all | paying others | one trusted receiver and no loop |
| Access Restriction, Ownable, Two-Step Ownership | anyone can call, or ownership goes to a wrong address | few privileged actions; prefer two-step | several duties: roles |
| Role-Based Access Control, Access Manager | one key holds every right | separate duties, least privilege | one duty |
| Timelock, Multisig | privileged change is instant | production privileges | test networks; an emergency pause must not wait: separate role |
| Pausable, Emergency Stop, Fail-Safe | a fault must be contained | value at risk | unpause has no governance |
| State Machine | functions called in the wrong phase | auctions, escrow, vesting | no phases |
| Commit-Reveal | values visible before a deadline | bids, votes, games | no front-running risk |
| Nonce, Deadline, Domain Separation | a signature is replayed | any signed message | the contract accepts no signed messages |
| Factory, Minimal Proxy Clone | many instances of one contract | cheap, non-upgradeable copies | one instance |
| Transparent, UUPS, Beacon Proxy | code must change after deployment | upgrade is a stated requirement | immutable is acceptable; storage layout must stay compatible |
| Diamond (multi-facet) | one contract exceeds size or must be modular | proven need | simpler proxy or several contracts |
| Merkle Proof Claim | storing a large list is costly | airdrops, allow-lists | short list |
| Oracle with staleness and bounds checks | outside data is needed | prices, random values | the value is already on chain |

## Sources

Opened 2026-11-30; wording here is our own. "Avoid when" and "simpler option" also contain our judgement.

- Gamma et al., summary: https://en.wikipedia.org/wiki/Design_Patterns ; intents and trade-offs: https://refactoring.guru/design-patterns/catalog ; language-level equivalents (Norvig): https://www.norvig.com/design-patterns/design-patterns.pdf
- Shared clients and lifetimes: https://learn.microsoft.com/en-us/azure/architecture/antipatterns/improper-instantiation/ ; https://learn.microsoft.com/en-us/dotnet/core/extensions/dependency-injection/service-lifetimes ; https://nodejs.org/api/modules.html
- Enterprise patterns: https://martinfowler.com/eaaCatalog/ ; injection and locator: https://martinfowler.com/articles/injection.html ; https://blog.ploeh.dk/2010/02/03/ServiceLocatorisanAnti-Pattern/ ; pool and null object: https://en.wikipedia.org/wiki/Object_pool_pattern ; https://en.wikipedia.org/wiki/Null_object_pattern
- Domain-driven: https://www.domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf ; https://martinfowler.com/bliki/DDD_Aggregate.html ; https://martinfowler.com/bliki/EvansClassification.html
- Functional: https://fsharpforfunandprofit.com/rop/ ; https://doc.rust-lang.org/std/option/ ; https://doc.rust-lang.org/book/ch09-00-error-handling.html
- Frontend and mobile: https://react.dev/learn/reusing-logic-with-custom-hooks ; https://react.dev/learn/passing-data-deeply-with-context ; https://martinfowler.com/articles/headless-component.html ; https://kentcdodds.com/blog/compound-components-with-react-hooks ; https://redux.js.org/tutorials/essentials/part-1-overview-concepts ; https://bloclibrary.dev/bloc-concepts/ ; https://developer.android.com/topic/architecture ; https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates ; https://web.dev/articles/virtualize-long-lists-react-window
- Testing: http://xunitpatterns.com/Test%20Double%20Patterns.html ; http://xunitpatterns.com/Fixture%20Setup%20Patterns.html ; https://martinfowler.com/articles/mocksArentStubs.html ; https://martinfowler.com/bliki/ObjectMother.html ; http://www.natpryce.com/articles/000714.html ; https://martinfowler.com/bliki/PageObject.html ; https://martinfowler.com/bliki/ContractTest.html
- Smart contracts: https://docs.soliditylang.org/en/latest/common-patterns.html ; https://docs.soliditylang.org/en/latest/security-considerations.html ; https://docs.openzeppelin.com/contracts/5.x/api/proxy ; https://docs.openzeppelin.com/contracts/5.x/access-control ; https://docs.openzeppelin.com/contracts/5.x/api/utils ; https://docs.openzeppelin.com/contracts/5.x/api/governance ; https://eips.ethereum.org/EIPS/eip-1167 ; https://eips.ethereum.org/EIPS/eip-2535
- Others: https://blog.ploeh.dk/2011/07/28/CompositionRoot/ ; https://en.wikipedia.org/wiki/Mixin ; https://martinfowler.com/bliki/FluentInterface.html ; https://www.destroyallsoftware.com/screencasts/catalog/functional-core-imperative-shell ; https://en.wikipedia.org/wiki/Memoization ; https://legacy.reactjs.org/docs/higher-order-components.html ; https://react.dev/reference/react/Component  ; https://react.dev/reference/rsc/server-components ; https://react.dev/reference/react/Suspense ; https://testing.googleblog.com/2012/10/hermetic-servers.html ; https://khanlou.com/2015/01/the-coordinator/ ; http://xunitpatterns.com/Parameterized%20Test.html ; https://en.wikipedia.org/wiki/Characterization_test ; https://docs.soliditylang.org/en/latest/solidity-by-example.html ; https://docs.openzeppelin.com/contracts/5.x/utilities
- Not confirmed on an opened page; verify before relying on detail: Container and Presentational, Skeleton, Oracle staleness checks, scoped lifetimes in frameworks other than .NET.
