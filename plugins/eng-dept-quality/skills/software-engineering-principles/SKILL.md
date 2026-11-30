---
name: software-engineering-principles
description: "Use when writing, refactoring or reviewing code and judging its quality: SOLID, KISS, DRY, YAGNI, coupling, complexity, staff-level trade-offs, reliability, code smells and which principle wins in a conflict."
license: Apache-2.0
metadata:
  department: engineering-foundations
  kind: process
  requires: agent-working-agreement engineering-contract
---

# Software Engineering Principles

## Purpose & When to Use

How to judge code while writing, refactoring or reviewing it. `software-engineering-architecture-patterns` decides the shape of the system; this skill decides the quality of the code inside that shape. Meaning, test and misuse of each principle, and which wins in a conflict, are in the references named below; read the one in question.

A principle is a reason to change code only when it names a concrete cost: a likely bug, a change that must be repeated, a test that cannot be written, a reader who will be misled. Never cite a principle without that cost.

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before any action that is destructive, costly, public, aimed at a shared or production system, moves money, weakens security, or cannot be undone, and at every stop this skill names. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Choose deliberately and say why.** Before designing or changing code, consult `software-engineering-architecture-patterns` and `software-engineering-principles`, and look for existing code to reuse. About to write a third copy of the same logic: extract it and reuse it instead. The final reply of every task that changed something contains this line, with real names:
   `Why this path: <architecture or pattern> + <principle>, because <reason>; reuses <what>; assumes <what>`
   "No pattern needed, because ..." is valid. Order: correct and safe, then simplest (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## The principles by name

Naming one is not a reason to apply it.

- **Simplicity** ([principles](references/principles.md)): KISS, YAGNI, DRY, WET, rule of three, AHA, simple design, least power, worse is better.
- **SOLID:** Single Responsibility, Open/Closed, Liskov Substitution, Interface Segregation, Dependency Inversion.
- **Structure:** separation of concerns, high cohesion and low coupling, encapsulation, information hiding, deep modules, Law of Demeter, tell-don't-ask, composition over inheritance, program to an interface, functional core with imperative shell, immutability, acyclic dependencies.
- **Behaviour:** fail fast, design by contract, parse don't validate, make illegal states unrepresentable, explicit over implicit, command-query separation, least astonishment, Postel's law with its limits, idempotency, errors as interface.
- **Change and readability:** small reversible steps, Boy Scout rule, broken windows, Chesterton's fence, single source of truth, convention over configuration, naming, small focused functions, single level of abstraction, comments that say why, consistency, measure before optimising.
- **GRASP** ([design vocabulary](references/design-vocabulary.md)): Information Expert, Creator, Controller, Low Coupling, High Cohesion, Polymorphism, Pure Fabrication, Indirection, Protected Variations.
- **Connascence:** name, type, meaning, position, algorithm, execution, timing, value, identity.
- **Control:** inversion of control (Hollywood principle), dependency injection, dependency inversion, service locator.
- **Packages:** REP, CCP, CRP, ADP, SDP, SAP.
- **Systems** ([systems and laws](references/systems-and-laws.md)): end-to-end principle, CAP, PACELC, fallacies of distributed computing, twelve-factor and the fifteen-factor extension.
- **Security and people:** least privilege, defence in depth, secure by default, zero trust, privacy by design, accessibility by default.
- **Testing and delivery:** test pyramid, FIRST, AAA, shift left, observability, trunk-based development, small batches, one-way and two-way doors, cost of delay.
- **Laws:** Conway, Gall, Hyrum, Brooks, Goodhart, Postel.
- **Staff judgment** ([staff judgment](references/staff-judgment.md)): design it twice, CUPID, boring technology, static stability, expand-migrate-contract and others.

## Procedure

1. **Look for reuse first:** search for an existing function, class, component or module before writing a new one, and say what you found (the search, the match or "none"). Reuse it when it means the same thing; extend it only if its present callers stay simple; otherwise write new code and say why. Then look for a fitting pattern in `software-engineering-architecture-patterns`.
2. **Correct and safe first.** No principle below justifies wrong results, lost data, weakened security or a broken public contract.
3. **Read the surrounding code.** Follow the project's conventions. Consistency beats a personal preference; a convention that causes real defects is raised with the user, not silently replaced.
4. **Write the simplest version that meets the requirement**, then run the questions for what you touched:

   | Question | Principle | Act when |
   |---|---|---|
   | Could this be shorter or plainer with the same behaviour? | KISS | a new reader needs an explanation |
   | Does any code serve a need nobody has stated? | YAGNI | no requirement or test uses it: remove it |
   | Must one rule be edited in several places? | DRY | the copies express the **same** knowledge and change together; usually at the third copy |
   | Does this unit change for unrelated reasons? | Single responsibility, separation of concerns, high cohesion | two different kinds of change request hit the same unit |
   | Does adding a variant mean editing every branch? | Open/closed | variants really are being added |
   | Can each implementation replace another without callers noticing? | Liskov | a subtype throws, narrows input or weakens a result |
   | Do callers depend on methods they never use? | Interface segregation | a change there forces unrelated callers to change |
   | Does policy import a driver, SDK or framework? | Dependency inversion | the policy cannot be tested without it, or it must be swappable |
   | Does code reach through objects or know their internals? | Low coupling, encapsulation, Law of Demeter, tell-don't-ask | an internal change breaks distant code |
   | Is behaviour inherited only to share code? | Composition over inheritance | the subtype is not a true substitute |
   | Would a caller be surprised by the name, default or side effect? | Least astonishment, command-query separation | a "get" changes state, or a name hides an effect |
   | Can an invalid state be built? | Make illegal states unrepresentable, parse at the boundary | the same check is repeated inside |
   | Where does a failure go? | Fail fast, explicit errors | an error is swallowed, or returned as a normal value |
   | Is it safe to repeat, and to crash half-way? | Idempotency, durability (`idempotency-durable-operations`) | it can be retried, queued or delivered twice |
   | Is this faster with proof? | No premature optimisation | keep the plain version until a measurement says otherwise |
   | Does it have more access than it needs? | Least privilege, secure by default | reduce it |

5. **Beyond one unit**, read the matching section of [references/staff-judgment.md](references/staff-judgment.md) and answer its question in the plan, decision block or review:

   | Work | Section | Question to answer |
   |---|---|---|
   | New module, interface or package | Complexity and module design | Is the interface much smaller than what it hides? What second design was considered? |
   | Choice of technology, tool or boundary | Decisions | One-way or two-way door? Why is what we have not enough? |
   | Any multi-step change | Change flow | Can it land in smaller, safe, independently reversible steps? |
   | Remote call, queue, job or scheduled work | Reliability | Timeout, limit, single retry layer, behaviour when the dependency is down? |
   | Access, input, personal data | Security and privacy | Does a mistake fail closed? Is every access checked? |
   | Schema, migration, money, time | Data | Who owns it, and how is it undone? |
   | Generated or delegated code | Working with AI-written code | Can the author explain it, and what independent check passed? |
   | Bug fixed | Change flow | What now prevents the whole class? |

6. **When principles conflict**, take the first that applies:
   1. Correctness, security, data safety
   2. Simplicity for the current requirement (KISS, YAGNI)
   3. Easy to change where change is already happening
   4. Removing duplication (DRY)
   5. Generality and reuse

   So: duplicate code beats the wrong abstraction, and an interface with one implementation needs a reason (a test double, an outside system, or a swap someone asked for).
7. **Leave it a little better, inside the change.** Improve only code the task touches, with behaviour covered by tests and as a separate commit (`everyday-change-workflow`). Report other problems; do not fix them in passing.
8. **Report only real trade-offs**, one line each: `<principle> over <principle> here because <cost>`. Do not recite the list.
9. **Record while working** which principles drove the choice and why, in the reply, the commit message or a decision record, at the size `software-engineering-architecture-patterns` gives (a trivial change needs a few words). Explaining does not mean stopping for approval: continue unless a working rule requires a yes.

**Where it is applied:** design of units in `implementation-planning`, the refactor step in `test-first-development`, step 6 of `everyday-change-workflow`, the design pass in `code-review-workflow`. Prefer a check a tool can enforce (complexity, import boundaries, duplication) added through `scripts/verify.d/`; thresholds start at the project's present value and only tighten.

## Verification

- The report names the reuse search, its result, and the principles that drove the choice.
- Behaviour is unchanged by refactoring: the same test command before and after, both exit 0, same test count.
- Every abstraction added has a named present user: list the callers with a search (for example `git grep -n "<Name>"`) and remove any with none.
- Every review finding that cites a principle states the concrete cost and an input, change or test that shows it. Otherwise drop it.
