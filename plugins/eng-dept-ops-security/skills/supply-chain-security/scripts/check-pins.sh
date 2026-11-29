#!/usr/bin/env bash
# usage: check-pins.sh [repo-root]
# Fails when a workflow uses an action that is not pinned to a 40-character commit SHA, a Dockerfile
# or Compose file uses an image without a digest, or a manifest has no committed lockfile.
# Looks at tracked files only, except installed agent skills that are exactly as installed (skill-dirs.mjs next to this file). Local actions (./) and images built in the same file are fine.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "${1:-.}"
git rev-parse --is-inside-work-tree >/dev/null
fail=0 seen=0 skills=()
if command -v node >/dev/null && [[ -f "$here/skill-dirs.mjs" ]]; then
  while IFS= read -r d; do skills+=(":(exclude)$d/"); done < <(node "$here/skill-dirs.mjs")
fi
err() { echo "FAIL: $*" >&2; fail=1; }
while IFS= read -r -d '' f; do
  case "$f" in
    .github/workflows/*.y*ml | */action.y*ml | action.y*ml)
      seen=$((seen + 1))
      while IFS= read -r u; do
        [[ "$u" == ./* || "$u" =~ @[0-9a-f]{40}$ || "$u" =~ ^docker://.+@sha256:[0-9a-f]{64}$ ]] || err "$f: $u"
      done < <(sed -nE 's/^[[:space:]]*(-[[:space:]]+)?uses:[[:space:]]*["'\'']?([^"'\''#[:space:]]+).*/\2/p' "$f")
      ;;
    Dockerfile | */Dockerfile | Dockerfile.* | */Dockerfile.* | *.Dockerfile)
      seen=$((seen + 1))
      stages=" scratch "
      while read -r image as name _; do
        [[ "$stages" == *" $image "* || "$image" =~ @sha256:[0-9a-f]{64}$ ]] || err "$f: FROM $image"
        if [[ "$as" == [Aa][Ss] ]]; then stages+="$name "; fi
      done < <(sed -nE 's/^[[:space:]]*[Ff][Rr][Oo][Mm][[:space:]]+(--[^[:space:]]+[[:space:]]+)*//p' "$f")
      ;;
    compose*.y*ml | */compose*.y*ml | docker-compose*.y*ml | */docker-compose*.y*ml)
      seen=$((seen + 1))
      while IFS= read -r image; do
        [[ "$image" == *"\${"* || "$image" =~ @sha256:[0-9a-f]{64}$ ]] || err "$f: image $image"
      done < <(sed -nE 's/^[[:space:]]+image:[[:space:]]*["'\'']?([^"'\''#[:space:]]+).*/\1/p' "$f")
      ;;
  esac
done < <(git ls-files -z -- . ${skills[@]+"${skills[@]}"})
need() { # need <manifest> <lockfile...>
  local m="$1" l; shift
  git ls-files --error-unmatch "$m" >/dev/null 2>&1 || return 0
  seen=$((seen + 1))
  for l in "$@"; do if git ls-files --error-unmatch "$l" >/dev/null 2>&1; then return 0; fi; done
  err "$m has no committed lockfile"
}
need package.json pnpm-lock.yaml package-lock.json yarn.lock bun.lock
need pyproject.toml uv.lock poetry.lock pdm.lock requirements.txt
need go.mod go.sum
need Cargo.toml Cargo.lock
((seen > 0)) || { echo "FAIL: nothing to check" >&2; exit 1; }
((fail == 0)) && echo "OK: $seen file(s) pinned"
exit "$fail"
