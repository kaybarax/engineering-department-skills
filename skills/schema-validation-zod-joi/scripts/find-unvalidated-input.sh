#!/usr/bin/env bash
# Lists places that read untrusted input outside a parse or validate call. Read-only, no dependencies, never prints values.
# Usage: find-unvalidated-input.sh <dir>...     exit 0 nothing found, 1 findings, 2 cannot run
# A text search, so it is a review list: read the input inside the call, parse(schema, req.body), and the line disappears.
# It also prints schema settings that accept unknown keys or coerce types. Those do not change the exit code.
# It cannot see: middleware that validated earlier, aliases of the request object, a schema that is too loose.
set -euo pipefail

[[ $# -gt 0 ]] || { echo "usage: find-unvalidated-input.sh <dir>..." >&2; exit 2; }
for dir in "$@"; do
  [[ -d "${dir}" ]] || { echo "FAIL: ${dir} is not a directory" >&2; exit 2; }
done

files="$(mktemp)"
trap 'rm -f "${files}"' EXIT
find "$@" \( -name node_modules -o -name dist -o -name build -o -name coverage -o -name .next -o -name .git \) -prune -o \
  -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mts' -o -name '*.cts' -o -name '*.js' -o -name '*.jsx' -o -name '*.mjs' -o -name '*.cjs' \) \
  ! -name '*.test.*' ! -name '*.spec.*' ! -name '*.d.ts' -print0 >"${files}"
[[ -s "${files}" ]] || { echo "FAIL: no source files in $*" >&2; exit 2; }

code=0
# shellcheck disable=SC2016 # awk program
xargs -0 awk '
  function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
  # True when text ends inside the parentheses of a parse or validate call.
  function inside(text,   rest, depth, i, c) {
    gsub(/(JSON|Date|path|url|URL|qs|querystring|cookie|semver|Number)\.parse/, "decode", text)
    rest = text
    while (match(rest, /(^|[^A-Za-z0-9_$])(parse|parseAsync|safeParse|safeParseAsync|validate|validateAsync|attempt)(<[^()]*>)?\(/)) {
      rest = substr(rest, RSTART + RLENGTH)
      depth = 1
      for (i = 1; i <= length(rest) && depth > 0; i++) {
        c = substr(rest, i, 1)
        if (c == "(") depth++
        else if (c == ")") depth--
      }
      if (depth > 0) return 1
    }
    return 0
  }
  FNR == 1 { before = ""; comment = 0 }
  {
    line = $0
    last[FNR % 5] = ""
    if (comment) { if (line !~ /\*\//) next; sub(/^.*\*\//, "", line); comment = 0 }
    gsub(/\/\*[^*]*\*\//, "", line)
    if (line ~ /\/\*/) { comment = 1; sub(/\/\*.*$/, "", line) }
    sub(/(^|[ \t])\/\/.*$/, "", line)
    rest = line; done = ""
    while (match(rest, input)) {
      start = RSTART; len = RLENGTH # inside() calls match() again; the match may include the "(" before the input
      if (!inside(before done substr(rest, 1, start))) {
        printf "UNVALIDATED %s:%d: %s\n", FILENAME, FNR, substr(trim($0), 1, 160)
        found = 1
        break
      }
      done = done substr(rest, 1, start + len - 1)
      rest = substr(rest, start + len)
    }
    if (line ~ loose) printf "LOOSE %s:%d: %s\n", FILENAME, FNR, substr(trim($0), 1, 160)
    # Calls that a formatter spread over lines: keep the last five.
    last[FNR % 5] = line
    before = ""
    for (i = 4; i >= 0; i--) if (FNR - i > 0) before = before last[(FNR - i) % 5] " "
  }
  BEGIN {
    input = "(^|[^A-Za-z0-9_$])(req|request|ctx\\.request|c\\.req|event)(\\.|\\[[\"\x27])(body|query|params|headers|cookies|rawBody|queryStringParameters|pathParameters)([^A-Za-z0-9_]|$)"
    input = input "|\\{[^{}]*(body|query|params|headers|cookies)[^{}]*\\}[ \t]*=[ \t]*(await[ \t]+)?(req|request|ctx\\.request|event)([^A-Za-z0-9_]|$)"
    input = input "|(req|request|res|response)\\.(json|formData|text)\\(\\)"
    input = input "|JSON\\.parse\\("
    input = input "|@(Body|Query|Param)\\([^()]*\\)[ \t]+[A-Za-z_]+\\??:[ \t]*(any|unknown|object|Record|\\{)"
    loose = "allowUnknown:[ \t]*true|stripUnknown:[ \t]*true|\\.unknown\\((true)?\\)|\\.passthrough\\(|looseObject\\(|forbidUnknownValues:[ \t]*false|forbidNonWhitelisted:[ \t]*false|convert:[ \t]*true|coerce\\.|enableImplicitConversion:[ \t]*true|additionalProperties:[ \t]*true"
  }
  END { exit found ? 1 : 0 }
' <"${files}" || code=$?

case "${code}" in
  0) echo "OK: no unvalidated input found in $*" ;;
  # xargs reports 123 (GNU) or 1 (BSD) when awk exits 1.
  1 | 123) exit 1 ;;
  *) echo "FAIL: the search did not finish (exit ${code})" >&2; exit 2 ;;
esac
