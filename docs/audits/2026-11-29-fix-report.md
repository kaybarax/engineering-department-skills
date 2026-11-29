# Fix report

What was done about [the audit](2026-11-29-repo-audit.md), how it was checked, and what is still open.

## How it was done
1. Shared foundation first: contract, working rules, authoring standard.
2. Thirteen agents in parallel, each owning separate folders, plus one for durable operations.
3. Four independent reviews, one trial on a new project and one on an existing project, by agents that wrote none of it.
4. Fixes for those findings, then a second attack review and a second new-project trial, and fixes for those.

Findings were reported by the agents that did the work and then sampled by reviewers. They were not all re-verified one by one by a person.

## Audit findings
The owners reported every finding as fixed or answered as not a defect, with these exceptions:

| Finding | State |
|---|---|
| M-16 | Partly: no per-skill version or tags |
| H-04 | Mitigated (co-installed and indexed); no harness documents skill-to-skill loading |
| I-11 | Branch pull requests still plan with state-reading credentials; disclosed in the skill |
| I-26 | Shared contract and AWS, Kubernetes and VPS workflows added; workflows still assume GitHub Actions |
| C-27 | Narrowed: skills state what they do not cover and stop for a specialist |

Corrections to the audit:
- F-13: ShellCheck ignores `severity` in `.shellcheckrc`; the stated cause was wrong, the effect real. Its self-test part was not a defect.
- F-23: promise rules were already present; only import rules were missing.
- B-09: not a defect for Prisma 7.10.1; real for Drizzle.
- B-15: partly; size is enforced by some stores. The confirm check is mandatory either way.
- B-22: the AsyncAPI 2-only and combined-ruleset claims were not defects.
- U-05: partly outdated; such pull requests now start runs that need approval.
- C-12: a floor exists on Polygon; only the constant was wrong.
- C-15: no deprecation marker found for `sp_std`.
- C-23: ERC-7518 is in Review, not Draft.
- Q-25: `pnpm pack --dry-run` is valid.

## Added beyond the audit
Engineering principles (with senior and staff level judgment), idempotency and durable operations, the sign-in module, a shared release gate, Apache-2.0 licence with attribution, and the process and technical skills listed as missing.

## Not verified
- No workflow has run on GitHub. No cloud, payment, email or model provider account was used.
- No agent harness has been observed loading or choosing these skills. Discovery comes from documentation.
- Native iOS and Android builds, device and screen-reader checks, a real VPS, managed databases, real failover, Windows.
- Smart contracts: no public network broadcast, hardware-wallet signing or external audit. Slither was not rerun after the last changes.
- Several providers and engines are guidance only. Each skill lists its own gaps.
- Legal and compliance text was not reviewed by a lawyer.

## Known limits
- The integrity checker and manifest are heuristics. An agent with write access can edit them; CODEOWNERS, branch protection and CI are the real control.
- The destructive-operation guard cannot tell that localhost is a tunnel to production.
- EAS and Railway deploys still run project code with their token (manual, gated).
- GitHub private repositories without Enterprise cannot require reviewers or attestations, so the release gate refuses production there.
- `contract-testing` assumes a package at the repository root.
- The last fixes after the second trial were tested in place but not by a third full trial.
- Pinned versions and action digests age.
