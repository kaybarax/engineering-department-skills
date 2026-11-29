#!/bin/sh
# Adapter contract (swap this file to change agent): read /input/task.md, edit /work, write /out/summary.md.
# The container is the boundary, so permission prompts are off; project hooks, MCP servers and settings are not loaded (--bare).
set -eu
# The proxy passes only a fixed list of fields and beta values; without this the CLI sends pre-release ones and is refused.
export CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
claude -p --bare --strict-mcp-config --permission-mode bypassPermissions \
  --model "${AGENT_MODEL:?}" --max-turns "${AGENT_MAX_TURNS:-40}" --max-budget-usd "${AGENT_MAX_BUDGET_USD:-5}" \
  --tools "Bash,Read,Edit,Write" --output-format text < /input/task.md > /out/summary.md
