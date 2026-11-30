# Reuse first, then patterns

Use this while writing or reviewing code. Repeating code that the project already has is the most common mistake of an agent working alone. Principles (DRY, rule of three, SOLID) are in `software-engineering-principles`; pattern details are in [design-patterns.md](design-patterns.md).

## Look for reuse first

Do this before adding a function, class, component, hook, client, type, constant, test helper or script.

1. **Say in one sentence what is needed** and list three to five words for it, with synonyms (create, build, make; fetch, load, get; format, render).
2. **Search the project**, names first, then behaviour. Adapt paths and types:
   ```bash
   git grep -nEi "(function|const|class|def|func|fn|interface|type) +[A-Za-z_]*(format|render)[A-Za-z_]*(price|amount|money)"  # by name
   git grep -nE "Intl\.NumberFormat|toFixed\("          # by the API it would have to call
   git grep -nE "new [A-Z][A-Za-z]*(Client|Pool|Service)\("   # clients already created
   git grep -nE "create[A-Z][A-Za-z]*\(|[A-Z][A-Za-z]*(Factory|Builder|Registry|Provider)([^A-Za-z0-9_]|$)" | head -40
   git ls-files | grep -Ei "(^|/)(shared|common|lib|utils?|core|packages|components|hooks|testing|fixtures)/" | head -60
   ```
3. **Look outward:** installed packages (lock file), the framework, the standard library and platform. Do not add a dependency for what one of these does.
4. **Read the candidates and their callers and tests.** A matching name is not a matching meaning.
5. **Choose**, in this order:
   1. use it as it is;
   2. extend it without changing existing callers (optional parameter, new implementation of its interface);
   3. extract the common part from the existing code, move both callers to it, tests first;
   4. write new code, in the place where the next person would search.
6. **Say what was found** in the report or pull request:
   ```text
   Reuse check: searched <terms, paths>. Found: <file:symbol> - used | extended | not suitable because <reason>.
   New: <file:symbol> because <nothing found | reason>. Pattern: <name, or plain function> because <problem>.
   ```
   "Nothing found" without the search terms does not count.

**Same or only similar?** Share code when it must change for the same reason. Two blocks that look alike but belong to different rules stay separate. A business rule, security check, schema or external client is shared at the second copy; other similar code can wait for the third. When sharing needs a flag per caller, it is the wrong abstraction.

## Signal to pattern

Try the column "First try" before the pattern.

### Creating things

| Signal seen in code | First try | Pattern or refactoring to consider |
|---|---|---|
| same construction in several places | one factory function | Factory Method (subtype decides), Builder (steps, options) |
| a client, pool, logger or configuration created per call or per file | create once at start-up, pass it in | Singleton scope through Dependency Injection |
| module-level instances of the same client in several files | one module that exports it, or inject | Composition Root |
| constructor with many arguments, many of them optional | options object | Builder, Introduce Parameter Object |
| provider-specific parts chosen together in many places | one map from provider to its set | Abstract Factory |
| switch on type that only decides what to create | map from type to constructor | Factory Method, Registry |
| copy an object and change a few fields, repeatedly | clone helper, defaults plus overrides | Prototype |
| object used before it is ready | build it complete | Builder, Factory |
| lazy creation that can run twice | runtime's once; share one promise | Once / Single-Flight |

### Branching and variation

| Signal seen in code | First try | Pattern or refactoring to consider |
|---|---|---|
| the same switch on type in several places | map from key to function | Strategy, Replace Conditional with Polymorphism |
| switch on a status, with illegal moves possible | transition table | State |
| long if-chain of checks before the work | guard clauses; list of checks | Chain of Responsibility, Specification |
| boolean flag parameters | two functions | Remove Flag Argument, Strategy |
| repeated null or missing checks | parse once at the edge | Null Object / Special Case, Option |
| new provider needs edits in many files | one interface, one registration | Strategy, Registry, Plug-in |
| type tree grows in two directions | split one out as a field | Bridge |
| many operations over stable types | exhaustive pattern match | Visitor |
| rules typed by users | existing expression library | Interpreter |

### Duplication and shared behaviour

| Signal seen in code | First try | Pattern or refactoring to consider |
|---|---|---|
| same lines in one file | Extract Function | Consolidate Conditional |
| same skeleton, different steps | function that takes the steps | Template Method |
| same lines in sibling classes | shared function or collaborator | Extract Class; Pull Up only if substitutable |
| repeated wrapping: try, log, time, retry, cache | one wrapping function or middleware | Decorator, Proxy, Chain of Responsibility |
| same call sequence on a subsystem | one function | Facade |
| same request, header and error code around calls | one client module | Gateway, Adapter |
| vendor types in many files | translate at one module | Adapter, Anti-Corruption Layer |
| same query or filter in many places | named query function | Query Object, Repository, Specification |
| same validation in several layers | one schema at the boundary | Value Object, Specification |
| same group of fields or arguments travels together | one type | Value Object, Introduce Parameter Object |
| primitive with rules: money, email, id | one type with a parser | Value Object |
| same fetch, loading and error state in components | one hook | Custom Hook, Server-State Cache |
| same markup with small differences | component with children | Component composition, Compound Components |
| props through many levels | pass children | Provider / Context |
| same test set-up | helper function | Test Data Builder, Object Mother |
| same selectors in UI tests | helper | Page Object |
| same test body, other values | table of cases | Parameterized Test |
| cross-cutting set-up copied into each service | shared package | Microservice Chassis or Service Template |

### Relationships and structure

| Signal seen in code | First try | Pattern or refactoring to consider |
|---|---|---|
| inheritance only to share code | composition | Delegation, Strategy; inherit only when the subtype can stand in everywhere |
| subclass disables or ignores parent behaviour | separate types | Replace Superclass with Delegate |
| one change edits many files | move the rule to one place | Move Function, Extract Class (shotgun surgery) |
| one file changes for many reasons | split by reason | Extract Class, vertical slice (divergent change) |
| method uses another object's data more than its own | move it there | Move Function (feature envy) |
| long message chains | ask the first object | Hide Delegate, Facade |
| class that only forwards | remove it | Remove Middle Man |
| objects that call each other in all directions | one coordinator | Mediator, domain events |
| caller notifies a growing list of others | callbacks | Observer; outbox if it must survive a crash |
| tree handled with type checks at each level | recursive function | Composite |
| action must be queued, logged or undone | plain data describing it | Command; Memento for state |
| hand-written paging or index loops | generator | Iterator |
| huge number of equal values in memory | share immutable values | Flyweight, after measuring |
| slow or restricted object behind a simple call | explicit call first | Proxy |
| several writes that must succeed together | one transaction | Unit of Work; Saga across services |
| dead, unused or "for later" code | delete | Remove Dead Code, Collapse Hierarchy |

## Before accepting the new structure

- Fewer places now change for the likely next request. If not, undo it.
- At least two real callers or variants, or a named boundary (outside system, test double, security rule).
- A shared instance is safe to share: thread-safe, no per-request or per-user data, closed on shutdown.
- A subtype passes the tests of its base type.
- Behaviour is unchanged: tests existed before and pass after. Existing duplicates were moved to the new code, or listed as left.
- Names say the problem domain; a pattern name in a class name helps only if readers need it.

## Sources

Opened 2026-11-30: https://refactoring.com/catalog/ ; https://refactoring.guru/refactoring/smells ; https://refactoring.guru/smells/duplicate-code ; https://refactoring.guru/smells/switch-statements ; https://refactoring.guru/smells/shotgun-surgery ; https://refactoring.guru/smells/speculative-generality ; https://en.wikipedia.org/wiki/Rule_of_three_(computer_programming) ; https://en.wikipedia.org/wiki/Composition_over_inheritance ; https://learn.microsoft.com/en-us/azure/architecture/antipatterns/improper-instantiation/ ; https://nodejs.org/api/modules.html . The mapping from signal to pattern and the search procedure are our own synthesis.
