#!/usr/bin/env bash
# Fails on files that should never be committed. Read-only.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

max_bytes="${HYGIENE_MAX_BYTES:-5242880}"
problems=0
report() {
  echo "HYGIENE: $*" >&2
  problems=$((problems + 1))
}

for required in README.md .gitignore .gitattributes .editorconfig; do
  [[ -f "${required}" ]] || report "${required} is missing"
done

count=0
while IFS= read -r -d '' file; do
  count=$((count + 1))
  case "${file}" in
    *.env.example | *.env.*.example) ;;
    .env | .env.* | */.env | */.env.*) report "environment file is tracked: ${file}" ;;
    node_modules/* | */node_modules/* | .DS_Store | */.DS_Store) report "generated file is tracked: ${file}" ;;
    playwright/.auth/* | */playwright/.auth/* | .auth/*.json | */.auth/*.json) report "signed-in browser state is tracked (live cookies; end those sessions): ${file}" ;;
  esac
  [[ -f "${file}" && ! -L "${file}" ]] || continue
  size="$(wc -c <"${file}")"
  ((size <= max_bytes)) || report "larger than ${max_bytes} bytes: ${file} (${size})"
done < <(git ls-files -z)
((count > 0)) || report "no tracked files"

code=0
markers="$(git grep -lIE '^(<{7}|>{7})( |$)')" || code=$? # 1 means none found, more means the search failed
((code <= 1)) || report "conflict-marker search failed (git grep exit ${code})"
[[ -z "${markers}" ]] || report "merge conflict markers: ${markers}"

# The same state saved under any other name.
code=0
state="$(git grep --cached -lI --all-match -e '"cookies"' -e '"httpOnly"' -e '"origins"' -- '*.json')" || code=$?
((code <= 1)) || report "browser-state search failed (git grep exit ${code})"
[[ -z "${state}" ]] || report "browser storage state with cookies is tracked: ${state}"

crlf="$(git ls-files --eol | awk '$1 == "i/crlf" || $1 == "i/mixed"')"
[[ -z "${crlf}" ]] || report "CRLF stored in the index: ${crlf}"

echo "hygiene: ${count} tracked file(s), ${problems} problem(s)"
((problems == 0))
