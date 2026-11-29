#!/usr/bin/env bash
# Turn the sandboxed work directory into a patch without trusting anything the agent wrote.
# Usage: collect-patch.sh <trusted-git-dir> <base-sha> <work-dir> <agent-out-dir> <artifact-dir>
# The work directory must have been exported without its .git (git checkout-index).
set -euo pipefail
git_dir="$1"; base="$2"; work="$3"; out="$4"; dest="$5"
mkdir -p "$dest"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null GIT_CONFIG_NOSYSTEM=1

# A nested .git could carry config or hooks; no legitimate change needs one. -iname also covers .GIT.
if [[ -n "$(find "$work" -iname .git -print -quit)" ]]; then echo "refused: .git entry in work directory" >&2; exit 1; fi

GIT_INDEX_FILE="$(mktemp -d)/index"; export GIT_INDEX_FILE
g=(git --git-dir="$git_dir" --work-tree="$work" -c core.fsmonitor=false -c core.hooksPath=/dev/null -c core.symlinks=true -c core.fileMode=true)
"${g[@]}" read-tree "$base"
(cd "$work" && "${g[@]}" add -A .)
"${g[@]}" diff --cached --binary --full-index --no-ext-diff --no-textconv --no-renames "$base" > "$dest/agent.patch"

# Copy only a regular file, never a link: a link would let the agent read runner files.
if [[ -f "$out/summary.md" && ! -L "$out/summary.md" ]]; then head -c 20000 "$out/summary.md" > "$dest/summary.md"; else : > "$dest/summary.md"; fi
wc -c "$dest/agent.patch" "$dest/summary.md"
