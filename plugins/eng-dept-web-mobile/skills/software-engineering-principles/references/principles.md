# Principles: meaning, test, misuse

## Simplicity
- **KISS.** Prefer the plain solution. *Test:* could a competent newcomer change it safely today? *Misuse:* dropping validation or error handling to look simple.
- **YAGNI.** Build for stated needs. *Test:* which requirement or test uses this? *Misuse:* skipping things costly to add later when they are already required (migrations, audit, access control).
- **DRY.** One authoritative place per piece of knowledge. *Test:* if the rule changes, must all copies change? *Misuse:* merging code that only looks alike; sharing domain code across bounded contexts.
- **Rule of three / AHA.** Wait until the shared shape is clear before abstracting.
- **Least power.** Use the least powerful tool that works: data before config, config before code, function before class, class before framework.

## SOLID
- **Single responsibility.** One reason (one kind of stakeholder) to change. *Misuse:* one-line classes spread over many files.
- **Open/closed.** Add a variant without editing tested code, at points that actually vary. *Misuse:* extension points nobody asked for.
- **Liskov substitution.** A subtype accepts at least what its parent accepts, promises at least as much, and fails the same way. *Test:* run the same contract tests against every implementation.
- **Interface segregation.** Small interfaces defined by what the consumer needs.
- **Dependency inversion.** Policy owns the interface; details implement it, wired at one composition root. *Misuse:* an interface for every class.

## Structure
- **Separation of concerns.** Input, rules, storage and presentation change separately.
- **High cohesion, low coupling.** Things that change together live together; the rest communicates through narrow interfaces.
- **Encapsulation / information hiding.** Hide the decision most likely to change.
- **Law of Demeter; tell, don't ask.** Ask an object to act instead of taking its insides apart. Plain data structures are exempt.
- **Composition over inheritance.** Combine parts; inherit only for true substitutability.
- **Functional core, imperative shell.** Keep decisions pure; keep I/O, time and randomness at the edge and passed in.
- **Immutability by default.** Share values, not mutable state.
- **Acyclic dependencies.** Imports point one way, from details toward policy.

## Behaviour
- **Fail fast.** Detect a broken assumption where it happens, with context. At system edges, degrade on purpose and visibly.
- **Parse, don't validate.** Turn outside input into a typed value once at the boundary; trust it inside.
- **Make illegal states unrepresentable.** Prefer types and constraints to checks and comments.
- **Explicit over implicit.** No hidden global state, clocks, environment reads or network calls.
- **Command-query separation.** Return a value or change state. Atomic operations that need both (pop, insert-returning) are fine when named so.
- **Least astonishment.** Names, defaults and effects match what a reader expects.
- **Robustness principle, with limits.** Be strict in what you send; accept variation only where a contract says so. Tolerating malformed or security-relevant input hides defects.
- **Idempotency.** Same request twice, same result. Needed wherever there are retries, queues or webhooks.
- **Errors are part of the interface.** Document them, keep the cause, never swallow, do not leak internals.

## Change
- **Small reversible steps.** Each leaves the project working.
- **Boy Scout rule.** Cleaner than found, inside the scope of the task only.
- **Refactor and change behaviour separately.** Never in one commit.
- **Chesterton's fence.** Learn why code exists (`git log -S`, `git blame`) before removing it.
- **Hyrum's law.** With enough users, every observable behaviour is depended on; treat it so before changing a public interface.
- **Single source of truth.** Derive or generate the copies.
- **Convention over configuration.** A good default beats an option.

## Quality
- **Test behaviour, not implementation.** Tests survive a refactor. Independent, repeatable, fast, self-checking.
- **Readable first.** Names carry intent; comments say why, not what; functions work at one level of abstraction.
- **Measure before optimising.** Profile, change one thing, measure again. Choosing a sane algorithm up front is not premature.
- **Least privilege, defence in depth, secure by default.** Closed unless opened on purpose.
- **Observability.** A failure can be explained from what is recorded, without secrets or personal data.
- **Twelve-factor for services.** Config in the environment, stateless processes, attached resources, disposability, logs as a stream.

## Smells worth acting on
| Smell | Likely cause | First move |
|---|---|---|
| Same edit in many files | scattered knowledge | gather it in one place |
| One file in every change | too many responsibilities | split by reason to change |
| Boolean parameter switches behaviour | two functions in one | split |
| Long parameter list, repeated group of values | missing concept | introduce a type |
| Primitive used for money, IDs, units | missing type | typed value |
| Test needs many mocks | coupling | move I/O to the edge |
| Comment explains what | unclear name or shape | rename or extract |
| Deep nesting | mixed cases | guard clauses, split |
| Unused parameter, layer or option | speculation | delete |
| `catch` that continues | hidden failure | handle, or let it fail |
