# Contributing

1. Read [docs/AUTHORING.md](docs/AUTHORING.md) and [engineering-contract](skills/engineering-contract/SKILL.md).
2. Add or edit `skills/<name>/`. For a new standard skill, put the two `working-rules` marker lines after the Architecture section; the sync fills them.
3. Check technical claims against current documentation, and set `last-verified` only if you did.
4. Run, and include the output in your pull request:

   ```bash
   node scripts/sync-working-rules.mjs && node scripts/sync-license.mjs && node scripts/build-catalog.mjs && node scripts/build-plugins.mjs   # or: npm run sync
   ./scripts/validate-skills.sh
   node --test tests/*.test.mjs
   ```

## Validator notes

- Policy values (departments, limits, port owners, retired names, allowlist) live in `scripts/lib/config.mjs`. A new port row in the contract needs an entry in `PORT_OWNERS`. An example service whose name looks like a skill goes in `REFERENCE_ALLOWLIST`.
- A content rule can be waived on one line with `validate-ok: <reason>` in a comment, for example a vendor that publishes no version tags. Reviewers should question each one. Structure, frontmatter, rules-block and link checks cannot be waived.
- Content checks are text patterns. Passing them does not mean a skill is correct.

## Tooling

`scripts/` uses only Node built-ins. The shell files are entry points; the logic is in `scripts/lib/`. The installer computes and checks its whole plan before writing. Add a failing test first for any change to it.

## Versions

The version in `package.json` is the single version; every plugin manifest is generated from it. `plugins/` and `.claude-plugin/marketplace.json` are generated: change `skills/`, `shared/plugin-packs.json` or a target, then rebuild. A new department goes into exactly one pack. See [docs/PLUGINS.md](docs/PLUGINS.md). Record changes in [CHANGELOG.md](CHANGELOG.md).

Contributions are accepted under the Apache-2.0 licence of this project ([LICENSE](LICENSE), section 5). Do not remove or edit NOTICE.
