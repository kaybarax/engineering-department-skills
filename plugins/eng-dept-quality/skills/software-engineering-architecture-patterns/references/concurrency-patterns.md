# Concurrency patterns

Part of the [design patterns](design-patterns.md). Order of preference: no sharing, immutable data, one owner per datum, the platform's tested primitive, and only then a lock you manage. In a single-threaded event loop there are no data races on ordinary objects, but state can still change across every `await`: check and write atomically, in the database or in one synchronous step.

## Organising work

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Thread Pool, Worker Pool | a thread per task is costly and unbounded | many short tasks; bounded queue | few long tasks, or tasks that wait on each other in one pool (deadlock) |
| Producer-Consumer | producers and consumers differ in speed | bounded buffer between them | a direct call is enough; unbounded buffer |
| Fork-Join, Map-Reduce | one large divisible computation | independent parts | parts share state, or are small |
| Work Stealing | uneven task sizes leave workers idle | runtime provides it | one queue is enough |
| Scheduler | decide which task runs next | priorities, fairness | platform does it |
| Pipeline (staged) | stages can run at once | stream processing, bounded links | one stage dominates |
| Future, Promise, async/await | result arrives later | input and output | dependent steps need no parallelism |
| Structured Concurrency | child tasks leak or lose errors | children end, fail and cancel inside their parent's scope | work must outlive the request: durable job |
| Cancellation Token, Two-Phase Termination | stop work cleanly | long or shutdown-sensitive work | work is instant |
| Semaphore, Concurrency Limit | too many parallel calls | fan-out to a dependency | one call |
| Barrier, Join | wait until all reach a point | phases | results can stream |

## Event handling

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Reactor | many connections, few threads | readiness events; handlers must not block | CPU-heavy handlers: worker |
| Proactor | wait on completion of asynchronous operations | the platform offers completion events | it does not: Reactor |
| Half-Sync/Half-Async | simple blocking code next to asynchronous input and output | queue between the two layers | one model is enough |
| Leader/Followers | hand-over between threads costs too much | threads take turns on event sources, measured | ordering needed, or pool and queue suffice |
| Acceptor-Connector | connection set-up mixed with service code | network frameworks | framework does it |

## Sharing state

| Pattern | Problem it solves | Use when | Avoid when / simpler option |
|---|---|---|---|
| Immutable Object, Copy-on-Write | readers see half-made changes | many reads, few writes | frequent large writes |
| Thread-Specific (Thread-Local) Storage | per-thread value without locks | context, buffers | pooled threads or async tasks leak it: use task or async context |
| Monitor Object | one method at a time on an object | short critical sections | long or blocking work inside |
| Lock, Scoped Locking | a section must not overlap | small; released on every exit path | a single atomic operation is enough |
| Read-Write Lock | many readers, rare writers | long reads, measured | short sections; upgrading read to write can deadlock; readers may starve writers |
| Optimistic concurrency, Compare-and-Swap | locks cost more than conflicts | version check with bounded retry | conflicts are common |
| Active Object | callers must not run the work themselves | queue plus own thread | a pool with a future |
| Actor | independent stateful entities | one mailbox each, bounded, supervised | shared transactions |
| Channels (CSP) | pass ownership instead of sharing | pipelines, signals | a plain return value |
| Single Writer, Singular Update Queue | conflicting updates | serialise per key | throughput needs partitions |
| Guarded Suspension | wait until a condition holds | short, bounded wait | long wait: event or queue |
| Balking | ignore a call in the wrong state | "already started" | make the state unrepresentable |
| Double-Checked Locking | lazy creation without locking each time | only the form the language documents | almost always: use the runtime's once or static initialisation, it is easy to get wrong |
| Once, Single-Flight | many callers trigger the same work | lazy singleton; share one promise; clear it on failure | work differs per caller |

## Checks before accepting concurrent code

- Name the shared data, its owner and the order in which locks are taken.
- Every queue, pool and retry has a bound and a behaviour when full.
- Check-then-act is one atomic step (unique constraint, conditional update, lock).
- Cancellation, timeout and error of a child reach the parent.
- Run the race detector or stress test the language offers; a passing unit test proves little.

## Sources

Opened 2026-11-30: https://www.dre.vanderbilt.edu/~schmidt/POSA/POSA2/conc-patterns.html ; https://en.wikipedia.org/wiki/Concurrency_pattern ; https://en.wikipedia.org/wiki/Reactor_pattern ; https://en.wikipedia.org/wiki/Proactor_pattern ; https://en.wikipedia.org/wiki/Thread_pool ; https://en.wikipedia.org/wiki/Producer%E2%80%93consumer_problem ; https://en.wikipedia.org/wiki/Readers%E2%80%93writer_lock ; https://en.wikipedia.org/wiki/Double-checked_locking ; https://en.wikipedia.org/wiki/Balking_pattern ; https://en.wikipedia.org/wiki/Guarded_suspension ; https://en.wikipedia.org/wiki/Barrier_(computer_science) ; https://en.wikipedia.org/wiki/Fork%E2%80%93join_model ; https://en.wikipedia.org/wiki/Work_stealing ; https://en.wikipedia.org/wiki/Structured_concurrency ; https://en.wikipedia.org/wiki/Futures_and_promises ; https://en.wikipedia.org/wiki/Actor_model ; https://en.wikipedia.org/wiki/Communicating_sequential_processes ; https://go.dev/ref/mem ; https://nodejs.org/api/worker_threads.html ; https://martinfowler.com/articles/patterns-of-distributed-systems/

Not confirmed on an opened page: Acceptor-Connector, Scoped Locking, Single-Flight.
