#!/usr/bin/env bash
# Lists places that read untrusted input outside a parse or validate call. Read-only, no dependencies, never prints values.
# Usage: find-unvalidated-input.sh <dir>...     exit 0 nothing found, 1 findings, 2 cannot run
# A text search, so it is a review list: read the input inside the call, parse(schema, req.body), and the line disappears.
# It also prints schema settings that accept unknown keys or coerce types. Those do not change the exit code.
# Comments, text in strings and templates, and regular expressions are skipped. A call may span any number of lines.
# In a route call, .get(...) to .route(...), it reads ({ body }) and ctx.body too; the route's own schema counts as validation:
# { body: S } of Elysia, { schema: { body: S } } of Fastify.
# It cannot see: middleware, guards and models that validated earlier; named handlers that destructure their argument; other aliases
# of the request object; computed names such as req[name]; a schema that is too loose; whether parse or validate is a validator; a
# destructured value that is parsed and also used raw.
# It does not know JavaScript: JSX text that holds a quote, a backtick, // or /* can hide the code after it (a quote up to the end
# of its line). A comment or template that never ends is reported. A line above 20,000 characters is not read and is listed as
# SKIPPED, which counts as a finding: check it by hand. *.min.js, *.min.mjs and *.min.cjs are left out. "return res.json()" counts as reading a fetch response.
# So it finds work; it is not a gate. The gate is the test of each route.
set -euo pipefail

[[ $# -gt 0 ]] || { echo "usage: find-unvalidated-input.sh <dir>..." >&2; exit 2; }
for dir in "$@"; do
  [[ -d "${dir}" ]] || { echo "FAIL: ${dir} is not a directory" >&2; exit 2; }
done

files="$(mktemp)"
trap 'rm -f "${files}"' EXIT
find "$@" \( -name node_modules -o -name dist -o -name build -o -name coverage -o -name .next -o -name .git \) -prune -o \
  -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mts' -o -name '*.cts' -o -name '*.js' -o -name '*.jsx' -o -name '*.mjs' -o -name '*.cjs' \) \
  ! -name '*.test.*' ! -name '*.spec.*' ! -name '*.d.ts' \
  ! -name '*.min.js' ! -name '*.min.mjs' ! -name '*.min.cjs' -print0 >"${files}"
[[ -s "${files}" ]] || { echo "FAIL: no source files in $*" >&2; exit 2; }

code=0
# shellcheck disable=SC2016 # awk program
xargs -0 awk '
  function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
  function report(line, text) {
    if (reported[file, line]++) return
    printf "UNVALIDATED %s:%d: %s\n", file, line, substr(trim(text), 1, 160)
    found = 1
  }
  function known(names, name) { return index(" " names " ", " " name " ") > 0 }
  # A hit inside a route call waits for the end of the file, because the schema may follow the handler.
  function hit(route, name, variable, line, text) {
    if (!route) { report(line, text); return }
    hits++
    hitRoute[hits] = route; hitName[hits] = name; hitVariable[hits] = variable; hitLine[hits] = line; hitText[hits] = text
  }
  function settle(   i, call) {
    for (i = 1; i <= hits; i++) {
      if (known(keys[hitRoute[i]], hitName[i])) continue
      if (hitVariable[i] != "") {
        call = code[hitRoute[i]]
        gsub(decoders, "decode", call)
        if (call ~ (validators "\\(([^()]*[^A-Za-z0-9_$()])?" hitVariable[i] "([^A-Za-z0-9_$]|$)")) continue
      }
      report(hitLine[i], hitText[i])
    }
    hits = 0
  }
  # The names that a handler takes out of its first argument: { body, params: { id }, query = {} }.
  function destructured(text, route,   i, c, level, part, name) {
    sub(/^[ \t]+/, "", text)
    if (substr(text, 1, 1) != "{") return
    for (i = 1; i <= length(text); i++) {
      c = substr(text, i, 1)
      if (c == "{" && level++ == 0) continue
      if (c == "}") level--
      if (level == 0 || (level == 1 && c == ",")) {
        name = part; sub(/[:=].*$/, "", name); name = trim(name)
        if (known("body query params headers cookie cookies", name)) {
          if (part ~ /:/) { sub(/^[^:]*:/, "", part); sub(/=.*$/, "", part); part = trim(part) } else part = name
          hit(route, name, part ~ /^[A-Za-z0-9_]+$/ ? part : "", FNR, $0)
        }
        part = ""
        if (level == 0) return
      } else part = part c
    }
  }
  # True when the text before a "(" names a parse or validate call.
  function validates(text) {
    sub(/[ \t]+$/, "", text)
    return text ~ (validators "$") && text !~ (decoders "$")
  }
  # The last code before this place: the calls look no further back.
  function recent() { return length(out) < 400 ? before out : substr(out, length(out) - 399) }
  # True when a "/" after this text starts a regular expression and not a division. After ")" only an if, while, for or with tells.
  function startsRegex(text) {
    if (afterCondition) return 1
    sub(/[ \t]+$/, "", text)
    return text == "" || text ~ /([(,=:[!&|?{};+*%~^-]|=>|(^|[^A-Za-z0-9_$])(return|typeof|case|in|of))$/
  }
  # Both return the length of what starts at this character of the line.
  function regexLength(from, last,   i, c, class) {
    for (i = from + 1; i <= last; i++) {
      c = chars[i]
      if (c == "\\") i++
      else if (c == "[") class = 1
      else if (c == "]") class = 0
      else if (c == "/" && !class) return i - from + 1
    }
    return 0
  }
  function stringLength(from, last, quote,   i, c) {
    for (i = from + 1; i <= last; i++) {
      c = chars[i]
      if (c == "\\") i++
      else if (c == quote) return i - from + 1
    }
    return last - from + 1
  }
  function emit(c,   i) {
    out = out c
    if (c !~ /^[ \t]*$/) { afterCondition = closedCondition; closedCondition = 0 }
    if (capturing) captured = captured c
    for (i = 1; i <= length(c); i++) { inside[++width] = calls; within[width] = route[depth] }
  }
  function open(c,   text) {
    text = recent()
    sub(/[ \t]+$/, "", text)
    if (c == "(") {
      depth++
      condition[depth] = text ~ /(^|[^A-Za-z0-9_$.])(if|while|for|for[ \t]+await|with)$/
      validating[depth] = validates(text); calls += validating[depth]
      route[depth] = route[depth - 1]; direct[depth] = 0
      if (text ~ /\.(get|post|put|patch|delete|options|all|route)(<[^()]*>)?$/) {
        direct[depth] = route[depth] = ++routes
        touched[routes] = 1
      } else if (direct[depth - 1] && !capturing && text ~ /[,:][ \t]*(async)?$/) { capturing = depth; captured = ""; return 1 }
    } else {
      level++
      owner[level] = 0
      if (direct[depth] && text ~ /[,(]$/) { owner[level] = direct[depth]; options[level] = 1 }
      else if (level > 1 && owner[level - 1] && options[level - 1] && text ~ /[^A-Za-z0-9_$]schema:$/) { owner[level] = owner[level - 1]; options[level] = 0 }
    }
    return 0
  }
  function close_(c, rest) {
    if (c == "}") { if (level > 0) level--; return }
    if (depth == 0) return
    if (capturing == depth) {
      capturing = 0
      if (rest ~ /^[ \t]*(:[^=]*)?=>/) destructured(captured, direct[depth - 1])
    }
    calls -= validating[depth]
    closedCondition = condition[depth]
    depth--
  }
  function reset() { before = ""; depth = calls = nested = level = capturing = afterCondition = closedCondition = 0; route[0] = direct[0] = 0 }
  # Reads one line into out (code only) and, for each character, inside[] (is it an argument of a parse or validate call?).
  function read(text,   i, c, two, n, word, last) {
    out = ""; width = 0
    last = split(text, chars, "") # one step per character, where substr() counts from the start of the line
    for (i = 1; i <= last; i++) {
      c = chars[i]; two = c (i < last ? chars[i + 1] : "")
      if (state == "comment") {
        if (two == "*/") { state = resume; i++ }
      } else if (state == "template") {
        if (c == "\\") i++
        else if (c == "`") { emit(c); state = "code" }
        else if (two == "${") { emit("{"); i++; braces[++nested] = 0; state = "code" }
      } else if (two == "/*") { resume = state; state = "comment"; opened = FNR; i++ }
      else if (two == "//") break
      else if (c == "\"" || c == "\x27") {
        n = stringLength(i, last, c)
        word = substr(text, i + 1, n - 2)
        emit(word ~ /^[A-Za-z]+$/ ? c word c : c c) # names matter in req["body"]
        i += n - 1
      } else if (c == "`") { emit(c); state = "template"; opened = FNR }
      else if (c == "/" && startsRegex(out) && (n = regexLength(i, last))) { emit("0"); i += n - 1 }
      else {
        if (c == "{" && nested) braces[nested]++
        else if (c == "}" && nested && braces[nested]-- == 0) { nested--; state = "template"; emit(c); continue }
        n = 0
        if (c == "(" || c == "{") n = open(c)
        else if (c == ")" || c == "}") close_(c, substr(text, i + 1))
        else if (c == ":" && level && owner[level] && match(recent(), /[A-Za-z]+[ \t]*$/)) {
          word = trim(substr(recent(), RSTART, RLENGTH))
          keys[owner[level]] = keys[owner[level]] " " (word == "querystring" ? "query" : word)
        }
        emit(c)
        if (n) captured = ""
      }
    }
  }
  function ended() { settle(); if (state != "code") report(opened, "a " state " starts here and never ends: check the rest of the file by hand") }
  FNR == 1 {
    if (NR > 1) ended()
    file = FILENAME; state = "code"; reset()
  }
  length($0) > 20000 {
    # Reading takes the square of the length. What this line leaves open is unknown.
    printf "SKIPPED %s:%d: a line of %d characters is not read; check it by hand\n", FILENAME, FNR, length($0)
    found = 1; state = "code"; reset()
    next
  }
  {
    # A new top-level statement: whatever was left open before it was misread or is broken.
    if (state == "code" && !nested && /^(export|import|const|let|var|function|async|class|type|interface)[ \t]/) reset()
    split("", touched)
    for (i = 1; i <= depth; i++) if (route[i]) touched[route[i]] = 1
    read($0)
    for (i in touched) code[i] = code[i] out " "
    rest = out; done = 0
    while (match(rest, input)) {
      at = done + RSTART; text = substr(rest, RSTART, RLENGTH); after = substr(rest, RSTART + RLENGTH - 1)
      # Koa answers with ctx.body = value.
      if (!inside[at] && after !~ /^[ \t]*=[^=>]/) {
        name = match(text, /(body|query|params|headers|cookies|cookie)/) ? substr(text, RSTART, RLENGTH) : text ~ /json|formData|text/ ? "body" : "other"
        hit(within[at], name, "", FNR, $0)
      }
      match(rest, input)
      done += RSTART + RLENGTH - 1
      rest = substr(rest, RSTART + RLENGTH)
    }
    if (out ~ loose) printf "LOOSE %s:%d: %s\n", FILENAME, FNR, substr(trim($0), 1, 160)
    before = substr(before out " ", length(before out) > 400 ? length(before out) - 400 : 1)
  }
  BEGIN {
    validators = "(^|[^A-Za-z0-9_$])(parse|parseAsync|safeParse|safeParseAsync|validate|validateAsync|attempt)(<[^()]*>)?"
    decoders = "(JSON|Date|path|url|URL|qs|querystring|cookie|semver|Number)\\.parse"
    request = "(req|request|ctx!?\\??\\.request|c!?\\??\\.req|event)"
    names = "(body|query|params|headers|cookies|rawBody|queryStringParameters|pathParameters)"
    input = "(^|[^A-Za-z0-9_$])" request "([ \t]+as[ \t]+[A-Za-z]+[ \t]*\\))?!?(\\??\\.|(\\?\\.)?\\[[\"\x27])" names "([^A-Za-z0-9_]|$)"
    input = input "|\\{[^{}]*(body|query|params|headers|cookies)[^{}]*\\}[ \t]*=[ \t]*(await[ \t]+)?(req|request|ctx\\.request|event)([^A-Za-z0-9_]|$)"
    input = input "|^[ \t]*\\}[ \t]*=[ \t]*(req|request|ctx\\.request|event)[ \t]*;?[ \t]*$"
    input = input "|(^|[^A-Za-z0-9_$])(req|request)!?\\??\\.(json|formData|text)\\(\\)"
    # Express answers with a bare res.json(); a fetch response is read for its value.
    input = input "|(await|return|[=(,:>])[ \t]*(res|response)!?\\??\\.(json|formData|text)\\(\\)"
    input = input "|(^|[^A-Za-z0-9_$])(ctx|context)!?\\??\\.(body|query|params|headers|cookie)([^A-Za-z0-9_]|$)"
    input = input "|(^|[^A-Za-z0-9_$])c\\.req\\.(param|queries|header|parseBody)\\("
    input = input "|(^|[^A-Za-z0-9_$])(req|request)!?\\??\\.nextUrl"
    input = input "|JSON\\.parse\\("
    input = input "|@(Body|Query|Param)\\([^()]*\\)[ \t]+[A-Za-z_]+\\??:[ \t]*(any|unknown|object|Record|\\{)"
    input = input "|@(Body|Query|Param)\\([^()]*\\)[ \t]+[A-Za-z_]+\\??[ \t]*[,)]|@Body\\([\"\x27][^()]*\\)[ \t]+[A-Za-z_]+\\??:[ \t]*(string|number|boolean)"
    loose = "allowUnknown:[ \t]*true|stripUnknown:[ \t]*true|\\.unknown\\((true)?\\)|\\.passthrough\\(|looseObject\\(|forbidUnknownValues:[ \t]*false|forbidNonWhitelisted:[ \t]*false|convert:[ \t]*true|coerce\\.|enableImplicitConversion:[ \t]*true|additionalProperties:[ \t]*true"
  }
  END { if (NR) ended(); exit found ? 1 : 0 }
' <"${files}" || code=$?

case "${code}" in
  0) echo "OK: no unvalidated input found in $*" ;;
  # xargs reports 123 (GNU) or 1 (BSD) when awk exits 1.
  1 | 123) exit 1 ;;
  *) echo "FAIL: the search did not finish (exit ${code})" >&2; exit 2 ;;
esac
