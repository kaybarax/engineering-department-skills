#!/usr/bin/env bash
# Tests find-unvalidated-input.sh on fixtures. Run after changing it.
set -euo pipefail
script="$(cd "$(dirname "$0")" && pwd)/find-unvalidated-input.sh"
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
wrong=0
check() { # name, wanted exit code, wanted text (empty for none); code on stdin
  mkdir -p "${work}/$1/src"
  cat >"${work}/$1/src/route.ts"
  local code=0 out
  out="$(bash "${script}" "${work}/$1/src" 2>&1)" || code=$?
  if [[ "${code}" != "$2" ]] || [[ -n "$3" && "${out}" != *"$3"* ]]; then
    echo "WRONG $1: exit ${code}, wanted $2 and \"$3\"; output: ${out}"
    wrong=$((wrong + 1))
  fi
}
check validated 0 'OK:' <<<'const user = parse(userSchema, req.body);'
check validated-async 0 'OK:' <<<'const user = await parseAsync(userSchema, await request.json());'
check validated-own 0 'OK:' <<<'const r = userSchema.safeParse(req.query); const j = schema.validate(req.params);'
check validated-json 0 'OK:' <<<'const event = parse(eventSchema, JSON.parse(text));'
check validated-lines 0 'OK:' <<'TS'
const user = parse(
  userSchema,
  req.body,
);
TS
check comment 0 'OK:' <<'TS'
// req.body is read elsewhere
/* JSON.parse(text)
   req.query */
const a = 1;
TS
check dto 0 'OK:' <<<'create(@Body() dto: CreateUserDto) {}'
check unvalidated 1 'UNVALIDATED' <<<'await users.insert({ ...req.body });'
check after-call 1 'UNVALIDATED' <<<'parse(userSchema, other); save(req.body);'
check later-line 1 'route.ts:2' <<'TS'
const user = parse(userSchema, req.body);
save(user, req.query.id);
TS
check destructured 1 'UNVALIDATED' <<<'const { body } = req;'
check json-parse 1 'UNVALIDATED' <<<'const event = JSON.parse(message);'
check json-is-not-validation 1 'UNVALIDATED' <<<'const id = JSON.parse(req.query.filter);'
check date-is-not-validation 1 'UNVALIDATED' <<<'const since = Date.parse(req.query.since);'
check fetch-json 1 'UNVALIDATED' <<<'const data = await response.json();'
check brackets 1 'UNVALIDATED' <<<"const x = req['body'];"
check nest-any 1 'UNVALIDATED' <<<'create(@Body() dto: any) {}'
check nest-inline 1 'UNVALIDATED' <<<'create(@Body() dto: { name: string }) {}'
check loose-is-listed 0 'LOOSE' <<<'const s = z.looseObject({});'
check coercion-is-listed 0 'LOOSE' <<<'const s = schema.prefs({ convert: true });'
code=0
bash "${script}" "${work}/missing" >/dev/null 2>&1 || code=$?
if [[ "${code}" != 2 ]]; then echo "WRONG missing directory: exit ${code}"; wrong=$((wrong + 1)); fi
mkdir "${work}/empty"
code=0
bash "${script}" "${work}/empty" >/dev/null 2>&1 || code=$?
if [[ "${code}" != 2 ]]; then echo "WRONG no source files: exit ${code}"; wrong=$((wrong + 1)); fi
echo "${wrong} wrong"
[[ "${wrong}" == 0 ]]
