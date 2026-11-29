#!/usr/bin/env bash
# Read-only audit of existing workflows for patterns that are unsafe beside an agent.
# Usage: audit-workflows.sh [workflows-dir]    Exit 1 on any finding, 2 if there is nothing to audit.
# Text matching, not a YAML parser: review each hit, and read what reusable workflows and local actions do.
set -euo pipefail
dir="${1:-.github/workflows}"
shopt -s nullglob
files=("$dir"/*.yml "$dir"/*.yaml)
((${#files[@]})) || { echo "no workflows in $dir" >&2; exit 2; }
found=0
hit() { found=1; printf '%s: %s\n' "$1" "$2"; }
has() { grep -qiE -- "$1" <<<"$2"; }

# The trigger block, whichever way `on` is written.
triggers() { awk '/^["'\'']?on["'\'']?:/ {on=1; print; next} /^[^ \t#-]/ {on=0} on' <<<"$1"; }
# Text of run:/script: blocks, one block per line, so expressions and commands that span lines are joined.
code_blocks() { awk '
  function flush() { if (inblock) print buf; inblock=0; buf="" }
  { match($0, /^[ \t]*/); ind=RLENGTH; line=$0; sub(/\r$/, "", line) }
  inblock && (line ~ /^[ \t]*$/ || ind > keyind) { t=line; if (t ~ /\\$/) sub(/\\$/, " ", t); else t=t " ;; "; buf=buf t; next }
  { flush() }
  match(line, /(^|[ \t{,-])["'\'']?(run|script)["'\'']?:([ \t]|$)/) { keyind=ind; if (line ~ /^[ \t]*-[ \t]/) { k=line; sub(/^[ \t]*-[ \t]+/, "", k); keyind=length(line)-length(k) } inblock=1; buf=substr(line, RSTART+RLENGTH) " ;; " }
  END { flush() }' <<<"$1"; }
# Everything else except environment mappings (NAME: ${{ ... }}), which are the safe way to pass text.
other_lines() { awk '/^[ \t]*-?[ \t]*["'\'']?[A-Z][A-Z0-9_]*["'\'']?:[ \t]/ {next} {print}' <<<"$1"; }

UNTRUSTED='issues|issue_comment|discussion|discussion_comment|pull_request_review|pull_request_review_comment|pull_request_target|workflow_run|fork|watch'
TEXT='github\.(head_ref|ref_name|base_ref)|github\.event\.(issue|comment|pull_request|review|discussion|head_commit|workflow_run|label|milestone|release|commits|pages|inputs|client_payload|ref|check_run|check_suite|sender|forkee|changes)([^a-z_0-9]|$)|(^|[^a-z_.0-9])inputs\.|tojson\([[:space:]]*github(\.event)?[[:space:]]*\)'
SAFE_TEXT='github\.event\.(issue|pull_request|comment|review|discussion|workflow_run|check_run|check_suite)\.(number|id|(head|base)\.sha|head_sha|merge_commit_sha|run_number|run_attempt)([^a-z_0-9.]|$)'
AUTHOR='author_association|collaborators/[^ ]*/permission|getcollaboratorpermissionlevel|\.github/agent/gate\.mjs|github\.(actor|triggering_actor|event\.(sender|comment\.user|issue\.user|review\.user)\.login)[[:space:]]*==|fromjson\([^)]*\),[[:space:]]*github\.(actor|event\.(sender|comment\.user|issue\.user|review\.user)\.login)'
ORIGIN='workflow_run\.(head_repository\.(full_name|id)|event)[[:space:]]*=='

for f in "${files[@]}"; do
  raw="$(sed -E "s/\\[['\"]([A-Za-z_]+)['\"]\\]/.\\1/g" "$f")"       # github['head_ref'] reads like github.head_ref
  text="$(sed -E '/^[[:space:]]*#/d; s/[[:space:]]#.*$//' <<<"$raw")" # without comments: a comment is not a control
  on="$(triggers "$text")"
  on_has() { grep -qE "(^|[^A-Za-z_])($1)([^A-Za-z_]|\$)" <<<"$on"; }
  secret="$(grep -oiE 'secrets(\.[A-Za-z_][A-Za-z0-9_]*|\[|: *inherit)' <<<"$text" | grep -vixE 'secrets\.GITHUB_TOKEN' || true)"
  perm_write="$(grep -E '(^|[[:space:],{])[a-z-]+:[[:space:]]*write([[:space:],}]|$)|permissions:[[:space:]]*write-all' <<<"$text" || true)"
  blocks="$(code_blocks "$raw")"

  on_has pull_request_target && hit "$f" 'uses pull_request_target'
  has '^permissions:' "$text" || hit "$f" 'no top-level permissions block'
  has 'permissions:[[:space:]]*write-all' "$text" && hit "$f" 'write-all permissions'
  if on_has pull_request && [[ -n "$secret" ]]; then
    hit "$f" 'pull_request workflow reads secrets: an agent branch is a same-repository branch, so its code would see them'
  fi
  if on_has 'issues|issue_comment|discussion|discussion_comment|pull_request_review|pull_request_review_comment' && [[ -n "$secret$perm_write" ]] && ! has "$AUTHOR" "$text"; then
    hit "$f" 'anyone can trigger this and it holds a secret or a write token: no author check found (look permission up, or use gate.mjs)'
  fi
  if on_has "$UNTRUSTED" && [[ -n "$secret" ]] && has '(^|[[:space:],{])contents:[[:space:]]*write|write-all' "$text"; then
    hit "$f" 'untrusted trigger with contents write and a secret: split reading, running and writing into separate jobs and tokens'
  fi
  if on_has workflow_run; then
    has '(head_sha|head_branch|workflow_run\.head_commit\.id)' "$(grep -E '^[[:space:]]*-?[[:space:]]*ref:' <<<"$text" || true)$(grep -E 'git (checkout|fetch|switch)|gh pr checkout' <<<"$blocks" || true)" \
      && hit "$f" 'workflow_run checks out the code that triggered it: untrusted code would run with this workflow'\''s token and secrets'
    has "$ORIGIN" "$text" || hit "$f" 'workflow_run without an origin check: compare head_repository or event before using its artifacts, output or secrets'
  fi
  while IFS= read -r line; do hit "$f" "unpinned action: ${line#"${line%%[![:space:]]*}"}"; done < <(grep -E '^[[:space:]]*-?[[:space:]]*uses:' "$f" | grep -vE 'uses:[[:space:]]*["'\'']?(\./|docker://[^ ]+@sha256:|[^ ]+@[0-9a-f]{40}([ "'\'']|$))' || true)
  # Attacker-chosen text in an expression inside run:/script: is code. Numeric and SHA fields are not attacker-chosen.
  while IFS= read -r b; do
    expr="$(grep -oE '\$\{\{([^}]|\}[^}])*\}\}' <<<"$b" | sed -E "s#$SAFE_TEXT#x\\4#g" || true)"
    [[ -n "$expr" ]] && has "$TEXT" "$expr" && { hit "$f" 'event text in an expression inside run: or script: pass it through env instead'; break; }
  done <<<"$blocks"
  has '\$\{\{[^}]*github\.event\.(issue|comment|pull_request|review|discussion)\.(title|body|head\.(ref|label))' "$(other_lines "$raw" | grep -vE '^[[:space:]]*(-[[:space:]]*)?run:' || true)" \
    && hit "$f" 'event text in an expression: check it is never code or an agent prompt'
  while IFS= read -r c; do
    has '(gh pr merge|pulls/[^ ]*/merge|pulls\.merge\(|mergePullRequest|enablePullRequestAutoMerge)' "$c" || continue
    has '--match-head-commit|(^|[^a-z_])sha([=:,]|[[:space:]]*[,}])|expectedHeadOid' "$c" || { hit "$f" 'merge without --match-head-commit (or sha): a push after approval would be merged'; break; }
  done < <(awk '{gsub(/ ;; |&&|\|\|/, "\n"); print}' <<<"$blocks")
  has 'runs-on:.*self-hosted' "$text" && hit "$f" 'self-hosted runner: must not run agent or fork code unless ephemeral'
done
exit "$found"
