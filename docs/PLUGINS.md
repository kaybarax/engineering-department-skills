# Plugins: maintainer guide

Skills in `skills/` are the source. `node scripts/build-plugins.mjs` copies them, byte for byte, into `plugins/<pack>/` and writes the manifests. `--check` reports drift and writes nothing; the validator, the tests and CI run it.

Pattern: one model, one generator, one small emitter per vendor. Other designs were weighed in [the research](plans/2026-11-29-plugin-distribution-research.md).

## Change something

| Change | Do |
|---|---|
| Add, rename or remove a skill | `npm run sync` |
| Add a department | Add it to one pack in `shared/plugin-packs.json`; the build fails until you do |
| Texts, prompts, keywords | `shared/plugin-packs.json`, `shared/plugin-readme.template.md` |
| Version | `package.json`, then `npm run sync` |
| Icon | `shared/plugin-icon.png` (square PNG, 512 to 2048 px, under 2 MB), then sync |
| Add a platform | One file in `scripts/lib/plugin-targets/`, one line in its `index.mjs`, one test |
| Drop a platform | Remove both; delete its root file by hand (the build deletes only inside `plugins/`) |

The build refuses: a pack over the listing budget or 512 files, a `plugin:skill` name over 64 characters, a link that leaves the pack, symlinks, and paths outside the pack.

## What reads what

`plugins/<pack>/plugin.json` (Agent Plugins 1.0.0): Codex, ChatGPT, Copilot, VS Code, Cursor, Antigravity, Devin. `plugins/<pack>/.claude-plugin/plugin.json`: Claude Code and Devin. `.claude-plugin/marketplace.json`: Claude Code, Codex, Copilot. Only what [the evidence](audits/plugin-evidence) records has been observed; the rest is from vendor documentation.

## Before a public release

Each step is a separate decision of the owner: push, tag, every submission, every publish, every vendor's terms.

1. `npm run check`, the tests, `claude plugin validate . --strict`, and per pack `claude plugin validate plugins/<pack> --profile directory --strict`.
2. Icon final: Anthropic sets the listing icon once, at the first submission.
3. Privacy statement and support channel approved.
4. After the tag: install from the Git source in an empty configuration folder and repeat the evidence checks.
5. Submit the core pack first. Order and steps: [development plan](plans/2026-11-29-plugin-development-plan.md), phases 4 to 8.

Known points for a submission:

- Anthropic's checklist restricts unpinned launcher commands (`npx`, `uvx`). Skills contain such commands as text for the project's own tools. Whether the portal counts them is not known.
- The OpenAI directory needs extra presentation fields that are not emitted yet (plan task T18).
- The Antigravity marketplace file format differs from the Claude one; a pack folder validates, the marketplace file does not.
- The blockchain pack is not meant for the Anthropic and OpenAI directories (their cryptocurrency rules).
- Two plugins installed together list the shared skills twice; an unprefixed skill name then matches several.
