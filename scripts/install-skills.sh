#!/usr/bin/env bash
# Installs, updates or uninstalls skills in a project. Needs Node 20 or newer and nothing else.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 20 ]]; then
  echo "ERROR: Node.js 20 or newer is required." >&2
  exit 1
fi
exec node "${here}/install.mjs" "$@"
