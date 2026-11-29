#!/usr/bin/env bash
# Read-only inventory of a repository: deployables, data stores, cross-app imports, shared writers.
# Findings are text matches and must be confirmed by reading the code.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
section() { printf '\n## %s\n' "$1"; }
# Exit 1 from grep means no match; anything above is a failed search and must not read as "(none)".
none_or_fail() {
  local code=$?
  ((code == 1)) || exit "${code}"
  echo "(none)"
}
# Unmodified installed skills are not part of the project (list-installed-skills.mjs of repository-hygiene).
skip=()
if [[ -f scripts/list-installed-skills.mjs ]]; then
  listed="$(node scripts/list-installed-skills.mjs --format pathspec)"
  while IFS= read -r spec; do
    if [[ -n "${spec}" ]]; then skip+=("${spec}"); fi
  done <<<"${listed}"
fi
tracked() { git ls-files -- . "${skip[@]+"${skip[@]}"}"; }
search() { git grep -nI -E "$@" "${skip[@]+"${skip[@]}"}" || none_or_fail; }

section "Build manifests"
tracked | grep -E '(^|/)(package\.json|pyproject\.toml|go\.mod|Cargo\.toml|pubspec\.yaml|pom\.xml|build\.gradle(\.kts)?)$' || none_or_fail
section "Deployables and infrastructure"
tracked | grep -E '(^|/)([^/]*Dockerfile[^/]*|(docker-)?compose[^/]*\.ya?ml|Chart\.yaml|[^/]+\.tf|wrangler\.(toml|jsonc?)|vercel\.json)$' || none_or_fail
section "Migrations and schemas"
tracked | grep -Ei '(^|/)(migrations?|alembic|prisma|drizzle)/|\.prisma$' || none_or_fail
section "Database connections by file"
search '(DATABASE_URL|MONGO(DB)?_URI|REDIS_URL|createPool|PrismaClient|mongoose\.connect|create_engine|sql\.Open)' -- ':!*.md' ':!*lock*'
section "Write statements by file (table written from more than one app = shared writer)"
search -i '(insert into|update [a-z_."]+ set|delete from|\.(insertOne|insertMany|updateOne|updateMany|deleteMany)\()' -- '*.ts' '*.js' '*.py' '*.go' '*.sql' '*.java' '*.rs'
section "Imports that reach into another app"
search "from ['\"](\.\./)+(apps|services)/|(\.\./){3,}" -- '*.ts' '*.tsx' '*.js' '*.mjs'
section "Ports and public URLs"
search '(EXPOSE [0-9]+|^[[:space:]]*-[[:space:]]*"?[0-9.:]*[0-9]{4,5}:[0-9]{2,5}"?)' -- '*Dockerfile*' '*.yml' '*.yaml'
section "Files changed together most often (last 500 commits, top-level pairs)"
git rev-parse --verify --quiet HEAD >/dev/null || { echo "(no commits)"; exit 0; }
# awk prints the first 15 lines: head would close the pipe and fail the script with exit 141.
git log -500 --format='@%h' --name-only | awk -F/ '
  /^@/ { for (a in s) for (b in s) if (a < b) n[a " + " b]++; delete s; next }
  NF > 1 { s[NF > 2 ? $1 "/" $2 : $1] = 1 }
  END { for (a in s) for (b in s) if (a < b) n[a " + " b]++; for (k in n) print n[k], k }' | sort -rn | awk 'NR <= 15'
