#!/usr/bin/env bash
# Every public package must build, pack and install cleanly.
set -euo pipefail
cd "$(dirname "$0")/../.."
node --run build
dirs=()
while IFS= read -r f; do
  if [[ "$(node -p 'String(Boolean(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).private))' "$f")" == false ]]; then
    dirs+=("$(dirname "$f")")
  fi
done < <(git ls-files 'package.json' '*/package.json')
if ((${#dirs[@]} == 0)); then echo "FAIL: no public package found" >&2; exit 1; fi
exec node scripts/verify-package-install.mjs "${dirs[@]}"
