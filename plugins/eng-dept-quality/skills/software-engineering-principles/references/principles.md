# Code principles: meaning, test, misuse

Code-level principles. Objects, GRASP, connascence and packages: [design-vocabulary.md](design-vocabulary.md). Systems, security, testing, delivery and laws: [systems-and-laws.md](systems-and-laws.md), which also holds the sources. "Yields to" names what wins in a conflict; with no such note, use the precedence in `SKILL.md`.

## Simplicity
- **KISS (keep it simple).** Prefer the plain solution. *Test:* could a competent newcomer change it safely today? *Misuse:* dropping validation or error handling to look simple; calling the familiar option simple. *Yields to:* correctness, security.
- **YAGNI (you aren't gonna need it).** Build for stated needs; early work costs build, delay, carrying and repair. *Test:* which requirement or test uses this? *Misuse:* skipping things costly to add later when they are already required (migrations, audit, access control); refusing refactoring and tests, which YAGNI depends on. *Yields to:* a one-way door, where a cheap provision now beats an impossible change later.
- **DRY (don't repeat yourself).** One authoritative place per piece of knowledge, including schemas, docs and build files. *Test:* if the rule changes, must all copies change? *Misuse:* merging code that only looks alike; sharing domain code across bounded contexts; tests so shared nobody can read them. *Yields to:* clarity and low coupling.
- **WET (write everything twice).** A counterweight: two copies are tolerable. *Misuse:* a licence to copy a business rule, a security check or a contract value; those have one source from the first copy.
- **Rule of three.** Abstract at the third occurrence. *Misuse:* a fixed count; three lookalikes with different reasons to change stay apart.
- **AHA (avoid hasty abstractions).** Wait until the shared shape is clear; prefer duplication to the wrong abstraction. To leave a wrong one: inline it into each caller, delete what that caller does not use, then extract again. *Misuse:* never abstracting.
- **Simple design (Beck), in order:** passes the tests, reveals intention, no duplication, fewest elements. *Misuse:* reading the last rule first.
- **Least power.** Use the least powerful tool that works: data before config, config before code, function before class, class before framework. *Misuse:* growing configuration into an untested language.
- **Worse is better.** A small, simple, partial thing that ships may spread and improve where the complete one never arrives. *Misuse:* excusing wrong results, data loss or an insecure default. Here it may trade completeness, never correctness.

## SOLID
- **Single Responsibility Principle (SRP).** Gather what changes for the same reason, separate what does not; the reason is one kind of stakeholder. Not "does one thing". *Misuse:* one-line classes spread over many files. *Yields to:* high cohesion.
- **Open/Closed Principle (OCP).** Add a variant without editing tested code, at points that actually vary. *Misuse:* extension points nobody asked for. *Yields to:* YAGNI until a second variant is real.
- **Liskov Substitution Principle (LSP).** A subtype accepts at least what its parent accepts, promises at least as much, keeps its invariants and fails the same way. *Test:* run the same contract tests against every implementation. Applies to duck types and remote implementations too. *Misuse:* forcing a hierarchy because two things share fields. A violation is a correctness defect, so it yields to nothing lower.
- **Interface Segregation Principle (ISP).** Small interfaces defined by what the consumer needs. *Misuse:* one interface per method.
- **Dependency Inversion Principle (DIP).** Policy owns the interface; details implement it, wired at one composition root. *Misuse:* an interface for every class; an interface shaped like the vendor's API. *Yields to:* KISS for stable, low-risk dependencies such as the standard library. Not the same as dependency injection: see [design-vocabulary.md](design-vocabulary.md).

## Structure
- **Separation of concerns.** Input, rules, storage and presentation change separately. *Misuse:* layers that only pass calls on; splitting one feature by file type so that every change touches all.
- **High cohesion, low coupling.** Things that change together live together; the rest communicates through narrow interfaces. *Misuse:* "zero coupling" through events or strings, which hides it instead.
- **Encapsulation.** Keep state with the operations that protect its rules. *Misuse:* a getter and setter for every field.
- **Information hiding (Parnas).** Build a module around a decision likely to change and hide it; do not cut modules by processing step. *Misuse:* hiding what callers need (cost, failure, consistency).
- **Deep modules (Ousterhout).** Much behaviour behind a small interface. *Misuse:* a god object. *Conflict with short functions:* extract when the piece can be understood alone; if the reader must hold both in mind, keep it together.
- **Law of Demeter.** Talk to yourself, your fields, your parameters and what you created. Plain data structures and fluent builders are exempt. *Misuse:* counting dots; a wall of forwarding methods.
- **Tell, don't ask.** Ask an object to act instead of taking its insides apart. *Misuse:* abolishing queries; putting presentation or storage into domain objects. *Yields to:* separation of concerns.
- **Composition over inheritance.** Combine parts; inherit only for true substitutability or a type designed for it. *Misuse:* ten delegating wrappers where one sound subtype was clearer.
- **Program to an interface.** Depend on the promised behaviour, not on a concrete class; "interface" does not require the language keyword. *Misuse:* a pair of `IThing` and `ThingImpl` with one use.
- **Functional core, imperative shell.** Keep decisions pure; keep I/O, time and randomness at the edge and passed in. *Misuse:* loading a whole table to keep a rule pure.
- **Immutability by default.** Share values, not mutable state. *Misuse:* shallow immutability taken as deep; copying large data in a measured hot path, where local mutation behind a pure interface wins.
- **Acyclic dependencies.** Imports point one way, from details toward policy.

## Behaviour
- **Fail fast.** Detect a broken assumption where it happens, with context. *Misuse:* crashing a whole service for one bad message. *Conflict with availability:* inside a unit fail fast; at system edges degrade on purpose and visibly, and never continue with data that may be corrupt.
- **Design by contract.** State preconditions (caller's duty), postconditions (supplier's duty) and invariants. A subtype may weaken the first and strengthen the others. *Misuse:* assertions, which may be disabled, as validation of outside input.
- **Parse, don't validate.** Turn outside input into a typed value once at the boundary; trust it inside. *Misuse:* parsing in scattered pieces while already acting on the input; trusting a "parsed" value after it crosses another trust boundary.
- **Make illegal states unrepresentable.** Prefer types and constraints to checks and comments. *Misuse:* type machinery costlier than the error; baking in a rule the business changes monthly.
- **Explicit over implicit.** No hidden global state, clocks, environment reads or network calls. *Misuse:* threading ten parameters everywhere.
- **Command-query separation (CQS).** Return a value or change state. *Misuse:* splitting an atomic operation (pop, insert-returning, compare-and-set) into a race; confusing it with CQRS, an architecture. *Yields to:* atomicity.
- **Principle of least astonishment.** Names, defaults and effects match what a reader expects. *Misuse:* keeping a dangerous convention because it is familiar. *Yields to:* security.
- **Robustness principle (Postel's law), with limits.** Be strict in what you send; accept variation only where a contract says so. Tolerated errors become permanent, and hide defects and attacks (RFC 9413). *Wins:* rejecting with a useful error; tolerance only as a documented, temporary workaround or for planned extension (ignore unknown fields if the contract says so).
- **Idempotency.** Same request twice, same intended effect; the response may differ. Needed wherever there are retries, queues or webhooks. *Misuse:* assuming `PUT` is idempotent because the method says so; an idempotency key stored outside the transaction.
- **Errors are part of the interface.** Document them, keep the cause, never swallow, do not leak internals.

## Change
- **Small reversible steps.** Each leaves the project working.
- **Boy Scout rule.** Cleaner than found, inside the scope of the task only. *Misuse:* a mixed diff nobody can review. *Yields to:* small batches, Chesterton's fence.
- **Broken windows.** Visible neglect invites more; fix it or mark it contained. A software metaphor: the evidence for the criminology theory is disputed. *Misuse:* cosmetic crusades.
- **Refactor and change behaviour separately.** Never in one commit.
- **Chesterton's fence.** Learn why code exists (`git log -S`, `git blame`) before removing it. *Misuse:* keeping everything forever; once the reason is known to be gone, delete.
- **Hyrum's law.** With enough users, every observable behaviour is depended on; treat it so before changing a public interface. *Misuse:* freezing internals with no outside users.
- **Single source of truth (SSOT).** Derive or generate the copies. *Misuse:* confusing a cache or replica with a second truth; one global model for contexts that mean different things.
- **Convention over configuration.** A good default beats an option. *Misuse:* conventions nobody can discover; fighting the framework. *Yields to:* explicitness for security and money.

## Readability (clean code)
- **Naming.** Names state intent, unit and effect, in the domain's words; length follows scope. *Misuse:* a long name instead of a missing concept.
- **Functions.** One purpose, few parameters, no flag argument, no hidden effect. *Misuse:* a line limit as a goal. *Yields to:* deep modules.
- **Single level of abstraction (SLAP).** Statements in a function sit at one level; mechanics move below. *Misuse:* extracting one-liners until the reader jumps ten times.
- **Comments.** Say why, constraints and non-obvious contracts; not what. *Misuse:* refusing all comments, or narrating code.
- **Consistency.** Follow the project's idiom.

## Quality
- **Test behaviour, not implementation.** Tests survive a refactor. More: [systems-and-laws.md](systems-and-laws.md), Testing.
- **Measure before optimising.** Profile, change one thing, measure again. Choosing a sane algorithm up front is not premature.
- **Observability.** A failure can be explained from what is recorded, without secrets or personal data.
- **Least privilege, defence in depth, secure by default.** Closed unless opened on purpose.

## Which wins
| Conflict | Wins, unless evidence says otherwise |
|---|---|
| DRY against low coupling between contexts | low coupling: copy, or share a contract rather than code |
| DRY against readable tests | readable tests |
| Open/closed, DIP against KISS, YAGNI | KISS, YAGNI until a real second variant, test double or outside system |
| SRP, small functions against deep modules | whichever lets a reader understand one piece alone |
| Tell, don't ask against separation of concerns | separation of concerns |
| CQS against atomicity | atomicity, named as such |
| Immutability against measured performance | performance, mutation kept local |
| Fail fast against availability | fail the unit, keep the service, report it |
| Postel's law against strictness | strictness, always for security-relevant input |
| Convention against a convention that causes defects | raise it with the user; do not replace it silently |
| Boy Scout rule against small batches | small batches |
| Worse is better against correctness | correctness |
| Least privilege against convenience | least privilege, then make the safe path easy |
| Metric against the goal it stands for | the goal (Goodhart's law) |

## Smells worth acting on
| Smell | Likely cause | First move |
|---|---|---|
| Same edit in many files | scattered knowledge | gather it in one place |
| One file in every change | too many responsibilities | split by reason to change |
| Boolean parameter switches behaviour | two functions in one | split |
| Shared code keeps gaining parameters and branches | wrong abstraction | inline, then extract again |
| Long parameter list, repeated group of values | missing concept | introduce a type |
| Primitive used for money, IDs, units | missing type | typed value |
| Test needs many mocks | coupling | move I/O to the edge |
| Comment explains what | unclear name or shape | rename or extract |
| Deep nesting | mixed cases | guard clauses, split |
| Unused parameter, layer or option | speculation | delete |
| `catch` that continues | hidden failure | handle, or let it fail |
