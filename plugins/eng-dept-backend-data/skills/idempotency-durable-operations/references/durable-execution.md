# Durable execution engines

They persist each step's **result**. A step that crashed after its effect and before its result was recorded runs again, so every step with an external effect still needs the key or lookup rule.

| | Temporal | DBOS | Restate |
|---|---|---|---|
| Runs as | separate service plus workers | library, state in PostgreSQL | separate server in front of handlers |
| Steps | activities may run or partly run several times ([docs](https://docs.temporal.io/activity-definition)) | steps may run again until checkpointed ([docs](https://docs.dbos.dev/architecture)) | `ctx.run` is retried; an abandoned attempt keeps running and its effects still happen ([docs](https://docs.restate.dev/develop/ts/durable-steps)) |
| Atomic with your data | no | yes for [transactions](https://docs.dbos.dev/typescript/tutorials/transaction-tutorial): checkpoint and rows commit together in the same database | no |
| Key for external calls | documented: run ID + activity ID | build from the workflow ID and step | documented: `${ctx.request().id}/charge` |
| Changing code with open runs | `patched` / `deprecatePatch`, or Worker Versioning | patching or versioning | immutable deployments: old runs stay on old code until drained |

Prefer a **business** key (`order-42:charge`) to a run ID: continue-as-new keeps the workflow ID and gets a new run ID, so a run-based key changes.

Rules:
- **Determinism:** workflow code has no I/O, clock, random, environment or iteration over unordered data except through the engine's helpers. Those go into steps.
- **Versioning:** adding, removing or reordering steps breaks open runs. Replay recorded histories in CI: Temporal TypeScript `Worker.runReplayHistory` / `runReplayHistories`; `DeterminismViolationError` fails the build. Prove it once by reordering two activities.
- **Timeouts:** every activity has start-to-close and a retry limit. Long ones heartbeat: the next attempt reads the last heartbeat details, and cancellation arrives only through heartbeats, throttled (80 % of the timeout). Treat heartbeat progress as possibly stale.
- **History:** Temporal warns at 10,240 events or 10 MB and stops at 51,200 events or 50 MB. Continue-as-new at a safe point, passing state and the ids of messages already handled.
- **Signals:** can arrive twice or early. Carry an id and deduplicate in workflow state. Drain handlers before continue-as-new (check your SDK's page).
- **Compensation:** register it before the step runs, make it idempotent, retry it until a person stops it. A step with unknown outcome is compensated only after its outcome is known.
- **Reset, redrive, restart:** they repeat effects after the reset point. Approval stop.
- Starting a workflow from a request: derive the workflow ID from the idempotency key and use the engine's reuse policy to refuse duplicates after completion too.

Do not adopt an engine for one step. A team must run it, back it up and upgrade it.
