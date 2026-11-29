# Antigravity: plugin evidence

- Tool: `agy` 1.5.16 (macOS). Date: 2026-11-29.
- Build: same copy as in [claude-code.md](claude-code.md).
- Validation and list commands ran with `HOME` set to an empty scratch folder. No install, no sign-in, no session.

## Validation

| Command | Exit | Result |
|---|---|---|
| `agy plugin validate plugins/<pack> --json`, all 7 packs | 0 each | 0 errors, 0 warnings, 2 notes each |
| `agy plugin validate plugins/<pack> --strict --json`, all 7 packs | 0 each | Same counts |
| `agy plugin validate .claude-plugin/marketplace.json --json` | 1 | 1 error, below |
| `agy plugin list --json` | not captured | `[]` |

Skills counted: core 19, web-mobile 16, backend-data 28, infra 21, ops-security 17, quality 28, blockchain 21.

Notes, read in full for core and four other packs and counted for all:

- `declares the Agent Plugins 1.0.0 $schema: it loads as an Agent Plugins plugin while the enable-agent-plugins-spec flag is on, and as a native plugin otherwise`
- `no logo: the plugin shows a generic icon.`

Marketplace error:

```text
failed to parse marketplace.json: json: cannot unmarshal string into Go struct field manifest.plugins.0.source of type marketplace.manifestSource
```

## Verdicts

| Check | Verdict |
|---|---|
| `agy plugin validate` per pack, with and without `--strict` | Observed, passes |
| Marketplace file accepted | Failed: a string `source` is not accepted |
| Checks 1 to 3, install, session | Not verified: needs the owner to be signed in and to agree |

## Findings

1. `agy` cannot read `.claude-plugin/marketplace.json`, because each `source` is a string. Packs validate one by one, so this matters only for a marketplace install. Smallest step: none now; if wanted, a separate target that emits the object form (its format was not looked up). Do not change the Claude file.
2. No logo, the same gap as the Claude icon finding (planned).

## User configuration

The top-level entries of the user's Gemini and Antigravity folder and its `config/plugins` folder: size and modification time unchanged. `agy --version` and `agy plugin --help` ran before the scratch `HOME` was set up.
