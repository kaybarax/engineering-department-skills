# Design vocabulary: GRASP, connascence, control, packages

Names for reasoning about where responsibility and dependency go. Use a name only with its concrete cost. Sources: end of [systems-and-laws.md](systems-and-laws.md).

## GRASP (Larman): who gets the responsibility
| Principle | Give it to | Misuse |
|---|---|---|
| **Information Expert** | the class holding the needed data | pulling storage or UI into domain classes; Pure Fabrication then wins |
| **Creator** | the class that contains, records, closely uses or has the data to initialise the new object | `new` of outside systems in domain code; a factory or composition root wins |
| **Controller** | a non-UI object for the system or use case, which delegates | a controller holding business rules |
| **Low Coupling** | the choice that adds fewest and weakest dependencies | coupling to stable things treated as harm |
| **High Cohesion** | the choice that keeps a unit's work related | a "utils" module |
| **Polymorphism** | the types themselves, when behaviour varies by type | types for two fixed cases; a plain branch wins |
| **Pure Fabrication** | an invented class when no domain class fits without harm | everything becomes a service around data-only objects |
| **Indirection** | an intermediary between two parts that should not know each other | a layer that only forwards |
| **Protected Variations** | a stable interface around a point predicted to vary | guarding variation nobody predicts; YAGNI wins |

When they disagree: Low Coupling and High Cohesion judge the others.

## Connascence: how two parts must agree
Two parts are connascent if changing one requires changing the other. Weak to strong, in the usual order:

1. Static, visible in the code: **name**, **type**, **meaning** (a magic value's interpretation), **position** (argument order), **algorithm** (both sides hash the same way).
2. Dynamic, visible only at run time: **execution** (order), **timing**, **value** (values constrained together, as in an invariant), **identity** (both must refer to the same instance).

Judge by **strength**, **degree** (how many parts) and **locality** (how far apart). Weaken it, reduce it, or bring it closer. Sources agree that dynamic is stronger than static and that name is weakest; the order of neighbours (such as meaning and position) differs. *Misuse:* removing all of it; strong connascence inside one function is fine. *Wins:* distance matters most, so fix strong coupling across module or service boundaries first.

## Control and dependencies: four different things
| Name | Question it answers | Misuse |
|---|---|---|
| **Inversion of control (Hollywood principle)** | who drives the flow: the framework calls you | control flow nobody can follow; a plain library call wins when you can choose |
| **Dependency injection** | how a dependency arrives: passed in | a container where constructor arguments are enough; injecting a low-level client and calling it decoupled |
| **Dependency inversion** | how abstract the dependency is: policy owns the interface | an interface for every class |
| **Service locator** | the object asks a registry | hidden dependencies; injection wins in reused code |

Any of these may be used without the others. Injection with a driver-shaped interface is not inversion.

## Package principles (Martin)
Cohesion, what goes in:
- **REP, Reuse/Release Equivalence.** The unit of reuse is the unit of release, versioned. *Misuse:* publishing a package with no outside user.
- **CCP, Common Closure.** What changes together is packaged together. *Misuse:* one package for all.
- **CRP, Common Reuse.** Do not make users depend on what they do not use. *Misuse:* a package per function.

Coupling, how they relate:
- **ADP, Acyclic Dependencies.** No cycles. Break one by inverting a dependency or extracting a shared part. Enforce with a tool. *Misuse:* extracting a "common" package that everything depends on.
- **SDP, Stable Dependencies.** Depend on what changes less. *Misuse:* stable by age only; stability means many dependents and few dependencies.
- **SAP, Stable Abstractions.** The more stable, the more abstract. *Misuse:* interfaces on stable concrete things (a standard library) that need none.

*Conflict:* REP and CCP make packages bigger, CRP smaller. Early and in an application, CCP wins (easy to develop). In a published library, REP and CRP win (easy to reuse). ADP is not traded.
