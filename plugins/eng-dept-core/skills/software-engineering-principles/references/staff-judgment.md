# Senior and staff level judgment

Principles for decisions that outlive one function. Take the section for the work at hand. Sources marked **[S]** were read on 2026-11-29 and are listed at the end; the rest is widely used practice, not checked against one source.

## Complexity and module design
- **Work on the cost over the code's life.** Match rigour to how long it must live and how many depend on it; state trade-offs with their costs. [S2]
- **Strategic over tactical.** Working code is not enough if each change makes the next harder. Design effort usually pays back within weeks, not months; that is judgment, not measurement. [S8] A throwaway prototype is an exception, and is thrown away.
- **Deep modules** (Ousterhout). Small interface, much behaviour hidden. Many shallow pass-through classes raise total complexity.
- **No information leakage.** One design decision lives in one module. The same decision visible in two is a hidden dependency.
- **Pull complexity down.** The module absorbs a hard case rather than passing it to every caller.
- **Define errors out of existence** where semantics allow (delete of a missing item succeeds), never by hiding a real failure.
- **Design it twice.** Sketch two different designs before choosing.
- **CUPID** as a check on feel: composable, does one thing, predictable, idiomatic, domain-based. [S1]
- **Connascence.** Coupling is worse when it is stronger, farther apart, or wider. Weaken it, bring it closer, or reduce it: positional arguments to named, shared magic values to one definition, call-order dependence to one call.
- **Package rules.** Group what changes together; do not force users to depend on what they do not use; no cycles; depend toward stability. Names and conflicts: [design-vocabulary.md](design-vocabulary.md).
- **Orthogonality, easier to change.** Unrelated things stay independent; between two correct designs choose the one easier to change.
- **Delete.** Remove dead code and permanently disabled flags instead of keeping them. [S10]
- **Wait for real cut points.** Factoring too early fixes the wrong boundaries. [S9]

## Decisions
- **One-way or two-way door.** Reversible: decide fast, small, by the person closest. Hard to reverse: write it down, get review, or first make it reversible (flag, adapter, expand and contract).
- **Boring technology.** Novelty is a limited budget. First show what makes the current stack too costly; when a new tool replaces an old one, commit to finishing the migration. [S3]
- **Optimise the whole.** Operating and learning cost usually exceeds the local gain of a better tool. [S3]
- **Evidence over authority.** Data and engineering principles outrank preference and rank; when neither decides, the author's choice or the existing style stands. [S4]
- **Tackle the riskiest assumption first**, with a spike or a tracer bullet: thin, complete, kept.
- **Debt on purpose.** Record what was borrowed, why, and what triggers repayment.
- **Back-of-envelope before building.** Estimate requests, bytes, latency, memory, money. [S12]
- **Buy, reuse, build**, in that order, unless it is what makes the product different.
- **Second-order effects.** Ask who else is affected, what it makes harder, what happens at ten times the size.
- **Conway's law.** Boundaries follow who owns them; a boundary nobody owns decays.

## Change flow
- **Small batches.** One self-contained change with its tests; refactoring separate from behaviour; nothing broken between steps. Generated code is kept just as small, because large diffs cannot be reviewed. [S5, S7]
- **Integrate often.** Short branches, unfinished work behind a flag, no regrouping into a big release. [S7]
- **Shift left.** Find it in design, types, static analysis or tests before review or production. [S2]
- **If you rely on it, test it in CI** (the "Beyonce rule"). Untested behaviour may be broken by others. [S2]
- **Code health rises with every change.** Approve what clearly improves it; do not hold it for perfection; never accept a change that lowers it without an emergency. Optional remarks are marked as such. [S4]
- **Hyrum's law** for anything public: plan for dependence on undocumented behaviour. [S2]
- **Expand, migrate, contract.** Old and new work together until every caller has moved, including during rollback.
- **Make the change easy, then make the easy change.**
- **Fix the class of problem.** After a bug: why was it possible, why not caught, where else? Prevent it with a type, test or check.

## Reliability
- **Timeout on every remote call**, set from measured latency. [S13]
- **Retry** only transient failures of idempotent operations, at **one** layer, with capped exponential backoff, jitter and a budget. [S13]
- **Avoid untested fallback paths**; they fail during outages. Make the main path better, or run the alternative continuously so it is failover. [S14]
- **Static stability.** Keep working on last known state when a dependency or control plane is down; recovery needs nothing new. [S15]
- **Constant work, few modes.** Do the same under stress; prefer re-applying full state to reacting to each change. [S16]
- **Limit everything:** queues, loops, batch sizes, payloads, concurrency. Shed load early and visibly. [S11, S12]
- **Small blast radius.** Isolate with cells, bulkheads and quotas; release in stages and roll back first, investigate second. [S11]
- **Fail sanely on bad config or input:** keep the last good state and alert. [S11]
- **SLOs from the user's view**, with an error budget that decides between speed and stability. An alert is a page, a ticket or a log, and a page needs a human action. [S11]
- **Assert invariants** for programmer errors; handle operational errors. [S12]
- **Remove toil.** Automate repeated manual work that grows with the service.
- **Operable by a newcomer:** runbook, dashboards, tested rollback, tested restore.

## Security and privacy
- **Economy of mechanism, fail-safe defaults, complete mediation, open design, separation of privilege, least privilege, least common mechanism, usable security.** [S17]
- **Secure by design and by default:** remove classes of flaw at design time; the safe setting needs no action. [S18]
- **Minimise data.** Do not collect, log or keep what is not needed.
- **Untrusted until parsed:** users, files, webhooks, model output, dependencies.

## Data
- **Data outlives code.** Model it carefully; one owner per datum; constraints in the database.
- **Every migration reversible or preceded by a tested backup.**
- **Exactly-once effect is at-least-once delivery plus idempotency.** Assume a crash between any two side effects; make progress durable before acting on it. How: `idempotency-durable-operations`.
- **State consistency needs** per operation instead of assuming them.
- **Money, time and identity** get explicit types, units, zones and rounding rules.

## Delivery as a service
- Twelve-factor: one codebase, declared dependencies, config in the environment, backing services as attached resources, separate build/release/run, stateless processes, environments alike, logs as streams. [S19] All twelve, the fifteen-factor extension and limits: [systems-and-laws.md](systems-and-laws.md).

## Working with AI-written code
- The author is accountable for every line, whoever typed it. Do not submit what cannot be explained.
- Strong version control, small batches, good internal context and a user focus are among the practices DORA associates with better results from AI. [S6]
- Independent verification: the check must not come only from the same reasoning as the code.

## Leadership in the work
- Write the decision down so that it can be challenged without you.
- Leave paths, defaults and checks that make the right thing the easy thing.
- Say what is unknown. Escalate disagreement early, with both options stated fairly. [S4]
- Simplify for others: the best outcome is often not building it.

## Where these conflict
Use the precedence in `SKILL.md`. Then: user harm over deadline, reversible over optimal, measured over argued, whole system over local.

## Sources
S1 cupid.dev · S2 abseil.io/resources/swe-book/html/ch01.html · S3 mcfunley.com/choose-boring-technology · S4 google.github.io/eng-practices/review/reviewer/standard.html · S5 google.github.io/eng-practices/review/developer/small-cls.html · S6 cloud.google.com/blog/products/ai-machine-learning/introducing-doras-inaugural-ai-capabilities-model · S7 dora.dev/capabilities/working-in-small-batches · S8 martinfowler.com/bliki/DesignStaminaHypothesis.html · S9 grugbrain.dev · S10 sre.google/sre-book/simplicity · S11 sre.google/sre-book/service-best-practices · S12 github.com/tigerbeetle/tigerbeetle/blob/main/docs/TIGER_STYLE.md · S13-S16 Amazon Builders' Library: timeouts, retries and backoff with jitter; avoiding fallback in distributed systems; static stability using Availability Zones; reliability, constant work and a good cup of coffee · S17 Saltzer and Schroeder 1975, cs.virginia.edu/~evans/cs551/saltzer · S18 cisa.gov/securebydesign · S19 12factor.net
