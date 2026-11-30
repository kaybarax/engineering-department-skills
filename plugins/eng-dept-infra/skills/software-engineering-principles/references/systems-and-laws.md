# Systems, security, testing, delivery and laws

How to decide on system shape and names of architectures: `software-engineering-architecture-patterns`. Judgment per kind of work: [staff-judgment.md](staff-judgment.md).

## Distributed systems
- **End-to-end principle.** Guarantee correctness at the endpoints that know what it means; lower layers may help as an optimisation only. *Misuse:* trusting a broker or TCP to mean "processed"; refusing a lower-layer retry that measurement supports.
- **CAP.** During a network partition a store cannot give both linearizable consistency and an answer from every non-failing node. *Misuse:* "pick two of three", or a CP/AP label on a whole product; many fit neither. Decide per operation.
- **PACELC.** If partitioned: availability or consistency; else: latency or consistency. The second half applies every day. *Misuse:* a fixed label where the level is tunable. *Wins:* consistency for money, identity and permissions; latency where a stale read is harmless and stated.
- **Fallacies of distributed computing.** False: the network is reliable; latency is zero; bandwidth is infinite; the network is secure; topology does not change; there is one administrator; transport cost is zero; the network is homogeneous. *Misuse:* fearing every call; a call inside one process has none of these, a reason not to distribute.
- **Idempotency, exactly-once effect.** See [principles.md](principles.md) and `idempotency-durable-operations`.

## Twelve-factor and beyond
Twelve: **codebase** (one, many deploys), **dependencies** (declared, isolated), **config** (in the environment), **backing services** (attached resources), **build, release, run** (separate), **processes** (stateless), **port binding**, **concurrency** (scale by processes), **disposability** (fast start, graceful stop), **dev/prod parity**, **logs** (event streams), **admin processes** (one-off, same release).
Beyond (Hoffman, fifteen): adds **API first**, **telemetry**, **authentication and authorization**.
*Misuse:* applied to libraries, CLIs, mobile apps or databases; secrets in plain environment files or logs because "config goes in the environment"; a rewrite of stateful software that needs state. *Wins:* the values and secret handling in `engineering-contract` and platform secret stores over a literal reading.

## Security and privacy
- **Least privilege.** Only the access needed, for only as long. *Misuse:* so tight that people share admin credentials.
- **Defence in depth.** Independent layers, so one failure is not a breach. *Misuse:* the same check twice; layers in place of fixing the hole.
- **Secure by default.** The untouched setting is the safe one, and errors fail closed. *Misuse:* fail closed where that endangers people; decide it explicitly with the user.
- **Zero trust.** Network location grants nothing; authenticate and authorise each request to each resource. *Misuse:* buying a product and keeping flat permissions; prompting so often that users approve blindly.
- **Privacy by design and by default.** Collect, keep and expose the least personal data for a stated purpose, from the design stage. *Misuse:* a consent box in place of minimisation; calling pseudonymised data anonymous. Not legal advice.
- **Accessibility by default.** Perceivable, operable, understandable, robust: in components and checks from the start. *Misuse:* an overlay or an automated score as proof. It is a requirement, so YAGNI does not remove it.

## Testing
- **Test pyramid.** Many fast narrow tests, fewer integrated, very few end to end. *Misuse:* a quota; mocking the database in software that is mostly queries. *Wins:* the narrowest test that can catch the failure.
- **FIRST.** Fast, isolated, repeatable, self-validating, timely. *Misuse:* isolating by mocking everything. *Wins:* repeatable over fast.
- **AAA.** Arrange, act, assert (given, when, then): one act per test. *Misuse:* a ban on several assertions about one outcome.
- **Shift left.** Find it earlier: in design, types, static analysis, tests. *Misuse:* dumping work on developers without tools, or dropping production checks.

## Operations and delivery
- **Observability.** Ask new questions about behaviour from outside through traces, metrics and logs. *Misuse:* collecting everything, including secrets; dashboards nobody uses.
- **Trunk-based development, small batches.** Short branches (hours to a day), merged often, trunk always green. *Misuse:* skipping review or tests to merge fast; flags never removed. *Wins:* a project's own branch rules until the user changes them.
- **Reversible decisions (one-way and two-way doors).** Decide reversible ones quickly; slow down for the rest, or make them reversible. *Misuse:* calling a data deletion or public contract a two-way door; treating every choice as one-way.
- **Cost of delay.** What waiting costs per unit of time; divide by duration to order work. *Misuse:* invented points treated as money; using it to skip safety work. *Wins:* correctness, security and legal duty are not ranked by it.

## Laws: observations, not rules
| Law | Says | Use | Misuse |
|---|---|---|---|
| **Conway** | a design mirrors the organisation's communication | align boundary and owner; change teams and design together (inverse Conway) | a reorganisation as the fix for code; services per team chart |
| **Gall** | a working complex system grew from a working simple one | ship the thin whole first | ignoring known hard limits (security, data model) |
| **Hyrum** | every observable behaviour gets depended on | narrow what is observable; test before removing | treating all internals as public |
| **Brooks** | adding people to a late project makes it later | cut scope, split by independent parts. By our inference the same holds for parallel agents on coupled work | refusing help on separable work |
| **Goodhart** | a measure made a target stops being a good measure | pair metrics, look at the outcome | having no metrics |
| **Chesterton's fence** | learn the reason before removing | read history and ask | never removing |
| **Broken windows** | neglect invites neglect | fix or contain | see [principles.md](principles.md) |
| **Postel** | liberal in, strict out | see [principles.md](principles.md) | tolerating malformed input |

A law explains a risk; it never overrides a requirement, a measurement or the precedence in `SKILL.md`.

## Sources
Opened on 2026-11-30, all in our own words. Misuse notes and conflict rules are our judgment unless a source is named in the text.

- SOLID: https://blog.cleancoder.com/uncle-bob/2020/10/18/Solid-Relevance.html and https://blog.cleancoder.com/uncle-bob/2014/05/08/SingleReponsibilityPrinciple.html
- KISS: https://en.wikipedia.org/wiki/KISS_principle
- DRY: https://www.artima.com/articles/orthogonality-and-the-dry-principle
- AHA and WET: https://kentcdodds.com/blog/aha-programming and https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction
- YAGNI: https://martinfowler.com/bliki/Yagni.html
- Simple design: https://martinfowler.com/bliki/BeckDesignRules.html
- Worse is better: https://www.dreamsongs.com/RiseOfWorseIsBetter.html
- Separation of concerns: https://cs.utexas.edu/~EWD/transcriptions/EWD04xx/EWD447.html
- Information hiding (commentary on Parnas): https://blog.acolyer.org/2016/09/05/on-the-criteria-to-be-used-in-decomposing-systems-into-modules/
- Deep modules against small methods: https://github.com/johnousterhout/aposd-vs-clean-code (first part read)
- Demeter: https://en.wikipedia.org/wiki/Law_of_Demeter
- Tell, don't ask: https://martinfowler.com/bliki/TellDontAsk.html
- CQS: https://martinfowler.com/bliki/CommandQuerySeparation.html
- Interfaces and composition: https://www.artima.com/articles/design-principles-from-design-patterns
- Control and injection: https://martinfowler.com/bliki/InversionOfControl.html, https://martinfowler.com/articles/injection.html, https://martinfowler.com/articles/dipInTheWild.html
- GRASP: https://en.wikipedia.org/wiki/GRASP_(object-oriented_design)
- Connascence: https://connascence.io/, https://dev.to/trikitrok/about-connascence-17ko, https://thoughtbot.com/blog/connascence-as-a-vocabulary-to-discuss-coupling
- Package principles: https://cnak.github.io/design/2016/04/26/package-principles.html
- Contracts: https://en.wikipedia.org/wiki/Design_by_contract
- Fail fast: https://en.wikipedia.org/wiki/Fail-fast_system
- Parse, don't validate: https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/
- Illegal states: https://blog.janestreet.com/effective-ml-revisited/
- Least astonishment: https://en.wikipedia.org/wiki/Principle_of_least_astonishment
- Robustness: https://www.rfc-editor.org/rfc/rfc9413.html
- Idempotency: https://httpwg.org/specs/rfc9110.html (9.2.2)
- Immutability: https://en.wikipedia.org/wiki/Immutable_object
- Single source of truth: https://en.wikipedia.org/wiki/Single_source_of_truth
- Convention over configuration: https://rubyonrails.org/doctrine
- Boy Scout rule: https://martinfowler.com/bliki/OpportunisticRefactoring.html
- Broken windows: https://blog.codinghorror.com/the-broken-window-theory/ and https://en.wikipedia.org/wiki/Broken_windows_theory
- Laws: https://martinfowler.com/bliki/ConwaysLaw.html, https://en.wikipedia.org/wiki/John_Gall_(author), https://www.hyrumslaw.com/, https://en.wikipedia.org/wiki/Brooks%27s_law, https://en.wikipedia.org/wiki/Goodhart%27s_law, https://fs.blog/chestertons-fence/
- End-to-end: https://en.wikipedia.org/wiki/End-to-end_principle
- CAP and PACELC: https://martin.kleppmann.com/2015/05/11/please-stop-calling-databases-cp-or-ap.html and https://en.wikipedia.org/wiki/PACELC_design_principle
- Fallacies: https://en.wikipedia.org/wiki/Fallacies_of_distributed_computing
- Twelve-factor and fifteen: https://12factor.net/ and https://developer.ibm.com/articles/15-factor-applications/
- Security: https://cheatsheetseries.owasp.org/cheatsheets/Secure_Product_Design_Cheat_Sheet.html and https://csrc.nist.gov/pubs/sp/800/207/final
- Privacy and accessibility: https://gdpr-info.eu/art-25-gdpr/ and https://www.w3.org/WAI/fundamentals/accessibility-principles/
- Testing: https://martinfowler.com/articles/practical-test-pyramid.html and https://en.wikipedia.org/wiki/Shift-left_testing
- Observability: https://opentelemetry.io/docs/concepts/observability-primer/
- Trunk-based: https://dora.dev/capabilities/trunk-based-development/
- Doors: https://aws.amazon.com/executive-insights/content/how-amazon-defines-and-operationalizes-a-day-1-culture/
- Cost of delay: https://en.wikipedia.org/wiki/Cost_of_delay

Search results only, page not opened: FIRST, single level of abstraction, the tension between package principles. Primary texts not read (books and papers by Larman, Martin, Meyer, Ousterhout, Brooks, Gall, Reinertsen, Hoffman, Parnas, Saltzer and others): the pages above are mostly secondary. Not checked against a source: rule of three, encapsulation, naming, comments, least power, functional core.
