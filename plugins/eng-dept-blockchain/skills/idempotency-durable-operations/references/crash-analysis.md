# Crash-point analysis

Do it on paper first; the crash tests then confirm it. Save as `docs/operations/<operation>.md`.

1. List **every** side effect in execution order: rows, messages, files, provider calls, cache entries, metrics used for billing, child jobs.
2. For each: owner, how a repeat is recognised, how its state can be queried, whether it can be undone.
3. Put a crash before and after each effect, and between "effect happened" and "recorded". Add: reply lost, process paused longer than its lease, two instances at once, database primary lost, deploy with different code.
4. Write what the restart sees and does. "Cannot happen" needs a reason (a constraint, a transaction), not a hope.

| # | Crash point | State left behind | Restart sees | Action | Effects in total |
|---|---|---|---|---|---|
| 1 | before key claimed | nothing | no row | run | 1 |
| 2 | after intent, before call | `calling` | unknown | key: repeat. Lookup: query, wait, decide. Neither: attention | 1 / 1 / 0 or 1 |
| 3 | after call, before recorded | `calling`, effect exists | the same as 2 | the same as 2 | 1 |
| 4 | after recorded | step done | continue | next step | 1 |
| 5 | after commit, before reply | completed | stored answer | replay | 1 |

Rows 2 and 3 look identical to the restart. That is why the rule depends on the provider and not on cleverness.

## Unknown outcome of an external call

Timeout, reset, 5xx, lost process: not a failure, an unknown. In this order:
1. Provider accepts a key and the first call is inside its retention window: repeat with the **same** key and the same parameters.
2. Provider can be queried by **your** reference: query. Found: record it. Not found: wait until a request still under way must have landed (provider timeout plus queueing), query again, only then repeat. A caller that was paused can still send later; this remains a risk without keys.
3. Neither: do not repeat. Mark for a person and reconcile from the provider's statement or export.

## Ordering and ownership

- Commit the intent before the call and the result after it. Never hold a transaction open across the call.
- Put the effect that cannot be undone last, after everything that can fail.
- A lease is a hint about time, not proof of ownership. Every write checks the fencing token in the same transaction. External systems usually cannot check it, so they need the key.
- Use the database clock for leases (`clock_timestamp()`; `now()` is the transaction start).
- Call timeout shorter than the lease. Renew before each call.
- Sequence numbers are assigned before commit, so "id greater than my last" skips rows that commit late. Select unpublished rows instead, and lock the aggregate row when order matters.
- `COMMIT` on a failed transaction returns `ROLLBACK` without an error. A connection lost during `COMMIT` is an unknown outcome: ask through the key.

## Retry budget and poison

Retry at one layer (three retries at five layers is 243 calls). Cap attempts per operation and retries per dependency. After the cap: `attention` or `dead_at`, alert, keep the payload. A poison event stops its own stream, not the others. Never drop it to make the queue move.
