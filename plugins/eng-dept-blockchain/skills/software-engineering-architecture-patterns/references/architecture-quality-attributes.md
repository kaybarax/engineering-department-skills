# From requirement to style and tactic

Use this before [catalog.md](catalog.md). A style is chosen because a measured requirement needs it, not because it is known. Try a tactic inside the present style first; change the style only when tactics cannot meet the number.

## 1. State the requirement so it can fail

Write each important quality as a scenario with six parts: source, stimulus, environment, artefact, response, response measure.

```text
Source: shopper   Stimulus: submits payment   Environment: peak, one zone lost
Artefact: checkout   Response: accepted once, no duplicate charge   Measure: p95 under 800 ms, 99.9 % in 30 days
```

"Fast", "scalable" and "secure" are not requirements until they have a measure. Take numbers from `requirements-intake-and-spec`; if missing, assume the safest number that is cheap to reverse and state it with its reason; ask once only where `../SKILL.md` section 1 says so.

## 2. Keep the list short

- Pick the three or so qualities that decide the structure. The rest get a sensible default.
- Check the whole set once so none is forgotten: suitable, reliable, secure, safe, efficient, usable, maintainable, flexible, operable. Add cost and legal limits.
- Qualities compete. Write which one yields: consistency or availability during a partition; latency or consistency without one; cost or redundancy; speed of change or uniformity; isolation or efficient sharing.
- Different parts have different lists. Split the system where the lists differ strongly, not evenly.

## 3. Requirement to tactic to style

| Requirement | Tactics to try first | Style when tactics are not enough | Price |
|---|---|---|---|
| Availability: survive an instance or zone loss | health checks, redundancy, graceful shutdown, timeouts | multi-zone | spare capacity |
| Availability: survive a region loss | tested restore from code and backups | active-passive, then active-active | replication, conflicts, rehearsal |
| A failure must not hit everyone | bulkhead, rate limit per tenant, staged release | cells, stamps | routing, more units to run |
| Recovery point and time | point-in-time backup, replication, scripted failover | pilot light, warm or hot standby, active-active | cost rises as the time falls |
| Low latency for one request | measure; index, cache, fewer calls, streaming reply | edge compute, read models, co-located data | staleness |
| Low latency far away | CDN, regional reads | geodes, active-active | consistency limits |
| High throughput | batching, pooling, asynchronous work, replicas | web-queue-worker, partitioned streaming, sharding | ordering, operations |
| Spiky load | queue, autoscale, admission limit, load shedding | serverless, space-based for extreme concurrency | cold start, eventual persistence |
| Strong correctness of state | one transaction, constraints, single writer | monolith or service-based with one database; aggregate per transaction | less independent scaling |
| Process over several owners | merge the owners; outbox | saga, durable workflow | compensation, visible intermediate states |
| Full history, proof of change | audit table, append-only log | event sourcing; permissioned ledger only between organisations | schema evolution, erasure |
| Frequent change by one team | modules, tests, flags | modular monolith, vertical slices | discipline on boundaries |
| Frequent change by many teams | module owners, contracts, independent pipelines | service-based, self-contained systems, microservices, micro-frontends | network, operations, duplicated effort |
| Replaceable suppliers | narrow port, contract tests | hexagonal; anti-corruption layer | mapping |
| Extension by others | events, versioned API | microkernel | long-lived contracts |
| Complex, changing rules | domain language, pure functions, tables of cases | domain-driven design, clean, rule engine | learning, mapping |
| Testability | pure core, injected clock and network | hexagonal; functional core | indirection |
| Confidentiality, tenant isolation | enforced row policy, encryption, least privilege | bridge or silo tenancy; stamps; split keys | cost per tenant |
| Hostile network or inside attacker | authentication and authorisation on every call, short credentials, logging | zero trust, segmentation, sandbox | identity platform, latency |
| Data must stay in a place | residency tags, region-pinned storage | stamps per region; federated analytics | no global joins |
| Works offline | local cache, outgoing queue | offline-first; local-first with merge types | conflicts, device security |
| Real-time collaboration | presence, optimistic update, version check | CRDT or operational transformation, actors | history growth |
| Analytics without harming operations | replica, scheduled export | warehouse, lakehouse, streaming; mesh with many domains | copies, governance |
| Operability by a small team | managed services, one deploy, few technologies | modular monolith on a managed runtime | provider dependence |
| Low cost | remove work, right-size, scale to zero, cheaper storage classes | serverless for rare work; pooled tenancy | limits, noisy neighbours |
| Portability | standard protocols, containers, data export | hexagonal at real provider boundaries | unused features |
| Safety (harm to people or property) | fail-safe default, limits, independent check, human confirmation | isolated safety function, redundancy with different designs | slower change, certification |
| Legacy must keep running | seam, comparison, flags | strangler, anti-corruption layer | two systems for a time |
| Answers from a model must be right | evaluation set, validation, citations | workflow with checks; human in the loop | latency, cost |
| Trust without one operator | signatures, transparency log | peer-to-peer, smart contract, rollup | cost, irreversible errors |

## 4. Compare candidates

1. Take two or three candidates, one of them the present or simplest.
2. Walk the top scenarios through each: what happens, which part decides the result (sensitivity point), which qualities pull apart there (trade-off point), what could fail (risk).
3. Reject on a failed measure, not on taste. Equal: the one that is easier to undo and to run.
4. Riskiest unknown: a small spike or load test before the decision (`load-performance-testing`).
5. Signs of a wrong split: calls in both directions, one change touching several deploys, shared tables, long synchronous chains, retries on retries.

## 5. Keep it true: fitness functions

A fitness function is an automatic check that a quality or boundary still holds. Each significant decision should leave at least one, run through `scripts/verify.d/` or monitoring, and be seen to fail once.

| Protects | Check |
|---|---|
| Module boundaries | import rules; no cycles; schema grants per module |
| Contracts | breaking-change diff; consumer contracts (`contract-testing`) |
| Latency, throughput | load test with a threshold; page and bundle budget |
| Reliability | error budget alert; fault injection; restore test with measured time |
| Security | dependency and secret scan; default-deny policy test; tenant crossover test |
| Operability | health, trace and log presence; drift check; runbook link |
| Cost | budget alert (`cost-budget-alerts`); unit cost trend |
| AI quality | evaluation score with a floor |

Prefer checks on the result over checks on the shape. Remove a check when its decision is superseded.

## 6. Record

Significant: decision block, and manifest entry. Hard to reverse: ADR as well, through `engineering-docs-adr-runbooks`. One decision per record: the scenario and number that forced it, alternatives with the measure they failed, the quality that yields, consequences, the fitness function that guards it, and the signal that would reopen it ("revisit when write load passes X"). Accepted records are superseded, never rewritten.

## Sources

Read on 2026-11-30: [six-part scenario (Bass et al.)](https://people.ece.ubc.ca/matei/EECE417/BASS/ch04lev1sec3.html), [arc42 quality dimensions](https://quality.arc42.org/dimensions/), [fitness functions](https://www.thoughtworks.com/insights/articles/fitness-function-driven-development), [ADR](https://adr.github.io/), [recovery options](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-options-in-the-cloud.html), [Azure styles as constraints](https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/), [geodes](https://learn.microsoft.com/en-us/azure/architecture/patterns/geodes). Seen in search results only: the SEI reports on ATAM and tactics. The mapping table is our synthesis, not a quotation of any of them.
