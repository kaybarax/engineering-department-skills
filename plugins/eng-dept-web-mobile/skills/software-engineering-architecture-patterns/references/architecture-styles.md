# More architecture styles

Continues [catalog.md](catalog.md), with the same rules: start from a requirement ([architecture-quality-attributes.md](architecture-quality-attributes.md)), choose the simplest that meets it, read "Avoid when".

## Mobile, offline and collaboration

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| UI and data layers, optional domain layer | default for a mobile app | one source of truth per data type; state flows down, events up; survives process death | - |
| Multi-module app | several teams, slow builds | features depend on interfaces, not on each other | one small team |
| Offline-first | users lose the network | local database is the source for the screen; durable outgoing queue, idempotent sync, conflict rule | always online, or the server must decide first |
| Local-first | users must own data and work without the vendor | primary copy on the device; the server helps sync and backup; end-to-end encryption where required | central control, reporting or strict invariants |
| CRDT, operational transformation | concurrent editing that must merge | use a proven library; plan history growth, deletes, schema change and permissions | unique or balance rules; last write or a lock is acceptable |
| Cross-platform shared code or native | cost against platform fit | share rules and data before UI; platform gates tested per platform | one platform only |

## Deployment topology

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Single zone or region, with backup and restore | recovery in hours is accepted | tested restore, everything rebuilt from code (`backup-restore-disaster-recovery`) | shorter recovery is required |
| Multi-zone | default for production | no state in one instance; capacity left after losing a zone | throw-away environments |
| Active-passive: pilot light, warm standby, hot standby | regional recovery in minutes, rising cost | replicated data and point-in-time backups; rehearsed, scripted failover that needs no control plane | the cost exceeds the loss |
| Active-active, multi-region | near-zero recovery, or users far apart | choose write global, write local or write partitioned; conflict rule; spare capacity; still keep backups | strict global order; one region meets the target |
| Geodes | any region can serve any user | replicated data, stated consistency | residency binds users to a region |
| Deployment stamps | scale, residency or isolation by copies of the whole unit | identical automation; tenant-to-stamp routing | few tenants |
| Cell-based | limit the blast radius, also inside one region | partition key, thin router, no shared state between cells, separate control plane, bounded cell size, release cell by cell | small scale; constant cross-cell work |
| Edge / CDN compute | work close to users | small state, graceful origin fallback | strong consistency needed |
| Fog, device edge (IoT) | devices act with poor links | local autonomy, store and forward, signed updates, device identity | always connected |
| Hybrid, multi-cloud | a legal, customer or existing-system constraint | one owner per workload; portable contracts, not the lowest common features | only to avoid lock-in, without a cost case |
| Isolated, air-gapped | regulation or very high risk | signed bundles, offline updates, local dependencies | ordinary risk |

## Security

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Defence in depth | always | independent controls at edge, network, identity, application, data; none is the only one | - |
| Zero trust | remote staff, several networks, service to service | no trust from location; verify user, device and workload before each session; protect resources, not segments | one isolated host with no remote access; large estates: stage the rollout |
| Segmentation, demilitarised zone | public edge before private systems | deny by default; small zones; outgoing limits | treated as the only control |
| Federated identity, central policy | several applications or services | outside identity provider; decision apart from enforcement; check in the service too (`identity-provider-auth-contract`) | one internal tool |
| Privilege separation, sandbox | untrusted input, code or plug-ins | least privilege per process; broker for risky calls | nothing is untrusted (rare) |
| Confidential computing, split keys | operator must not see data or hold a whole key | attestation; key ceremony; recovery plan | ordinary encryption meets the threat |

Choose controls from a threat model (`threat-modeling`), not from this table.

## AI and agents

Use the lowest level that passes the evaluation: one call, then a fixed workflow, then one agent with tools, then several agents.

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| Single model call | classify, extract, summarise | typed output, validation, evaluation set | steps or tools are needed |
| Retrieval-augmented generation | answers from your own documents | access checks on retrieval, citations, evaluation | a search page is enough |
| Prompt chain, sequential | fixed steps | check between steps | steps vary |
| Routing | distinct kinds of input | explicit default route; deterministic code when it can | one kind |
| Parallel, voting | independent parts or several opinions | a rule for combining and for conflicts | shared state; tight cost |
| Evaluator-optimiser, maker-checker | clear criteria, refinement measurably helps | bounded rounds, independent check | criteria are vague |
| Orchestrator-workers, planner with task ledger (magentic) | parts unknown in advance | bounded plan, limits, resumable, one owner of the result | fixed parts |
| Agent with tools, multi-agent | open-ended tasks with checkable results | least privilege, sandbox, limits, approval for risky effects (`multi-agent-coordination`) | a fixed workflow solves it |
| Handoff, group chat | the right specialist appears during work; debate helps | loop limits, small groups, one active owner | the order is known |
| Tool protocol server | many agents use the same tools | narrow typed tools, authorisation per user, untrusted results kept as data | one caller |
| Model gateway | several models, budgets or policies | keys, limits, fallbacks, logging without secrets | one model, one service |
| Human in the loop | costly or irreversible effects | show exact effect; durable wait; default deny | reversible and checked |

## Blockchain

| Style | Fits | Rules that make it work | Avoid when |
|---|---|---|---|
| On-chain core, off-chain services | smart contracts | minimal chain state, indexer rebuildable from events | a database is enough |
| Monolithic or modular chain | execution, settlement, consensus, data availability in one layer or several | state which layer gives which guarantee (`blockchain-modular-rollups`) | no need to run a chain |
| Optimistic or validity rollup | cheaper execution with base-chain security | data published to the base; challenge period or proof system understood; exit path tested | base chain is cheap enough |
| Validium, sidechain, plasma | very high volume, weaker trust accepted | state who can withhold data or censor; limit value | base-chain security is required |
| State or payment channel | few known parties, many updates | watch for disputes; funds locked | open set of parties |
| Application-specific chain | own fees, rules or order of execution | validator security, upgrades, bridges | a contract is enough |
| Permissioned ledger | several known organisations share a record | governance, identity, exit plan | one trusted operator |
| Upgradeable proxy, modular contract (facets) | required change after deployment | timelock, multisig, storage layout checks | immutable is acceptable |
| Account abstraction, intents | user keys, sponsored fees, batch actions | bounded sponsors and sessions (`blockchain-account-abstraction`) | ordinary accounts suffice |
| Oracle, bridge | outside data or another chain | several sources, staleness and rate limits, pause (`blockchain-cross-chain-interop`) | the value can be proved on chain |

## Sources

Read on 2026-11-30 and restated in our own words; other rows rest on common industry knowledge.

- Mobile: [Android architecture](https://developer.android.com/topic/architecture), [local-first](https://www.inkandswitch.com/essay/local-first/).
- Deployment: [recovery options](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-options-in-the-cloud.html), [cells](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/what-is-a-cell-based-architecture.html), [geodes and stamps](https://learn.microsoft.com/en-us/azure/architecture/patterns/geodes).
- Security: [NIST SP 800-207](https://csrc.nist.gov/pubs/sp/800/207/final). AI: [effective agents](https://www.anthropic.com/engineering/building-effective-agents), [agent orchestration](https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/ai-agent-design-patterns). Chains: [scaling](https://ethereum.org/developers/docs/scaling/), [data availability](https://ethereum.org/developers/docs/data-availability/), [ERC-2535](https://eips.ethereum.org/EIPS/eip-2535).
