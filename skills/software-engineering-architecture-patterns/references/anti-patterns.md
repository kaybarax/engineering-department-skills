# Anti-patterns

Part of the [design patterns](design-patterns.md). A common answer that costs more than it gives. Use the list in design and review: name the sign you saw (file and line), then the fix. A name without evidence is not a finding.

## Code and objects

| Anti-pattern | How it shows | Why it hurts | Do instead |
|---|---|---|---|
| God Object, Blob | one class or file that all changes touch | no reuse, no isolated test | Extract Class by reason to change; Facade stays thin |
| Copy-and-paste programming | the same block with small edits | one fix is missed in a copy | [look for reuse first](reuse-and-smells.md); extract with parameters |
| Reinventing the (square) wheel, Not Invented Here | a helper that the project or platform already has | more code, worse tested | search, then use the existing one |
| Spaghetti code | flow jumps, deep nesting, globals | cannot be followed | guard clauses, small functions, clear data flow |
| Lasagna code | many layers that only forward | every change crosses all | remove layers with no rule |
| Lava flow, Boat anchor | dead or unexplained code nobody dares remove | hides the real path | prove unused, delete; history keeps it |
| Poltergeist | short-lived class that only calls another | noise | inline it |
| Magic number, magic string, hard code | unexplained literals repeated | changed in one place only | named constant, enum, configuration |
| Soft code | behaviour moved into configuration without need | a program without tests | code, until variation is real |
| Inner-platform effect | a home-made rule engine, query language or ORM | a poor copy of the platform | use the platform |
| Interface bloat, constant interface | callers depend on what they do not use | wide breakage | smaller role interfaces |
| Call super | subclass must remember to call the parent | silent failure | Template Method with hooks, or composition |
| Yo-yo problem, deep inheritance | logic spread over many levels | hard to read, fragile base | composition |
| Circle-ellipse, refused bequest | subtype cannot keep the parent's contract | wrong behaviour for callers | separate types, or delegate |
| Sequential coupling | methods must be called in an order | misuse compiles | one operation, Builder, or state in types |
| Circular dependency | modules import each other | cannot build, test or split | move the shared part, or invert one dependency |
| Object orgy | internals open to all | no invariants | private state, behaviour with data |
| Action at a distance, global mutable state | a change elsewhere breaks this | untestable | pass values, inject |
| Service Locator | code fetches from a global | hidden dependencies, run-time errors | Dependency Injection |
| Singleton for convenience | mutable global behind `getInstance` | hidden coupling, shared test state | one instance injected |
| Anemic domain model | data objects plus services holding all rules | cost of a domain model without its benefit | move rules to the data they guard; for simple entry use Transaction Script on purpose |
| Error hiding, coding by exception | empty catch, exceptions as normal flow | failures unseen | handle, add context, or let it fail |
| Busy waiting | loop that checks | burns CPU | event, await, queue |
| Race hazard | check then act | works until load | atomic step |

## Design habits

| Anti-pattern | How it shows | Why it hurts | Do instead |
|---|---|---|---|
| Golden hammer, Silver bullet | the same pattern or tool for all problems | poor fit | two real alternatives |
| Cargo cult | structure copied without its reason | cost without benefit | state the problem it solves here |
| Pattern fever, speculative generality | interface, factory or layer with one use | indirection | delete; add at the second real need |
| Wrong abstraction | shared function with flags for each caller | every caller fears a change | inline it back, then extract what is truly common |
| Premature optimisation | complexity without measurement | slower change | measure first |
| Programming by permutation | random edits until it passes | unknown correctness | find the cause (`systematic-debugging-workflow`) |
| Abstraction inversion | users rebuild what is hidden inside | duplicate logic | expose the useful part |
| Leaky vendor model | provider types across the core | costly replacement | one adapter or gateway at the edge |

## Architecture and distributed systems

| Anti-pattern | How it shows | Why it hurts | Do instead |
|---|---|---|---|
| Big Ball of Mud | no visible structure, anything calls anything | change cost grows | module boundaries checked by a tool, one seam at a time |
| Distributed Monolith | services that must deploy, scale or fail together | cost of both styles | merge, or fix ownership and contracts |
| Shared database between services | several services write the same tables | hidden contract | one owner, API or events |
| Database as IPC | tables polled as a message bus by others | load, lock and coupling | queue; outbox with one owner is different |
| Stovepipe system | each system builds its own of everything | no reuse | shared contract or platform part |
| Dual write | database, then broker, without a shared commit | they diverge | Transactional Outbox |
| Retry storm | all layers retry, no backoff | turns a fault into an outage | one layer, backoff, jitter, breaker |
| Chatty I/O, N+1 | many small calls per request | latency | batch, join, coarse operation |
| Extraneous fetching | reads far more than used | waste | select and page |
| Improper instantiation | new client or pool per request | socket and memory exhaustion | one shared instance (Singleton scope) |
| No caching; caching without expiry | same costly read; stale for ever | slow or wrong | Cache-Aside with rules |
| Synchronous I/O, busy front end | blocks request or UI threads | no capacity | async, worker, queue |
| Busy database, monolithic persistence | all logic, or all data kinds, in one store | one bottleneck | move what does not belong |
| Noisy neighbour | one tenant uses all | others fail | limits, Bulkhead |
| Entity service, smart pipe | services per table; rules in bus or gateway | every feature crosses all | services by capability; logic at endpoints |
| Dependency hell | conflicting versions | blocked updates | fewer, pinned, updated dependencies |

## Tests

| Anti-pattern | How it shows | Why it hurts | Do instead |
|---|---|---|---|
| Over-mocking | test repeats the implementation | breaks on refactoring, misses bugs | real or fake collaborator, check results |
| Chained tests | one test needs another | order failures | Fresh Fixture |
| Sleep as synchronisation | fixed waits | slow and flaky | wait for a condition |
| General fixture | large set-up for all | unclear cause | Test Data Builder |

## Smart contracts

| Anti-pattern | How it shows | Why it hurts | Do instead |
|---|---|---|---|
| External call before state change | effects after interaction | reentrancy | Checks-Effects-Interactions |
| `tx.origin` for authorisation | check on the original sender | a called contract acts for the user | `msg.sender` and roles |
| Unbounded loop or push payments | loop over growing storage | block gas limit stops the contract | Pull Payments, pages |
| Block values as randomness, secrets on chain | predictable or public | manipulation | verifiable randomness, Commit-Reveal |

## Sources

Opened 2026-11-30: https://en.wikipedia.org/wiki/Anti-pattern ; https://en.wikipedia.org/wiki/List_of_software_anti-patterns ; https://www.laputan.org/mud/ ; https://martinfowler.com/bliki/AnemicDomainModel.html ; https://learn.microsoft.com/en-us/azure/architecture/antipatterns/ ; https://www.gremlin.com/blog/is-your-microservice-a-distributed-monolith ; https://blog.ploeh.dk/2010/02/03/ServiceLocatorisanAnti-Pattern/ ; https://en.wikipedia.org/wiki/Law_of_the_instrument ; https://en.wikipedia.org/wiki/Cargo_cult_programming ; https://en.wikipedia.org/wiki/Lava_flow_(programming) ; http://xunitpatterns.com/Fixture%20Setup%20Patterns.html ; https://docs.soliditylang.org/en/latest/security-considerations.html

Our own wording or not confirmed on an opened page: Pattern fever, Wrong abstraction, Leaky vendor model, Entity service and smart pipe, Sleep as synchronisation, General fixture, Over-mocking.
