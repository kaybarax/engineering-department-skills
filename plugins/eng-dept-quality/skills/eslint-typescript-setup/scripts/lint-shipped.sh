#!/usr/bin/env bash
# Lints the TypeScript and JavaScript that skills ship for a project with the config of this skill, laid out as a project
# copies it. Run after changing either. Needs all skills of the repository next to this one.
# Usage: lint-shipped.sh <project> [skill...]   node_modules of <project> has the packages below; nothing is written to it.
#        lint-shipped.sh --packages             prints them: npm i -E --ignore-scripts $(lint-shipped.sh --packages)
#                                               (CYPRESS_INSTALL_BINARY=0)
# Reports per skill. "auto" is repaired by lint:fix; "errors" are not, and fail. With skill names, only those can fail.
set -euo pipefail
skills="$(cd "$(dirname "$0")/../.." && pwd)"

if [[ "${1:-}" == --packages ]]; then
  {
    # The versions that the shipped manifests pin, then everything else that the files import.
    jq -r '(.dependencies + .devDependencies) | del(.typescript) | to_entries[] | "\(.key)@\(.value)"' \
      "${skills}"/{identity-provider-auth-contract/assets/auth-module,elysia-api-gateway-bootstrap/assets,bun-elysia-api-bootstrap/assets}/package.json
    printf '%s\n' eslint@10 @eslint/js@10 'typescript@<6.1.0' typescript-eslint globals eslint-config-prettier eslint-plugin-import-x \
      eslint-import-resolver-typescript @babel/parser @types/node@22 @nestjs/{common,core,platform-express,swagger,testing} \
      @types/{express,pg,supertest,react,react-dom} class-{transformer,validator} express helmet pg supertest reflect-metadata rxjs zod \
      @testcontainers/postgresql drizzle-{kit,orm} prisma@7 cypress @playwright/test @tanstack/react-query @testing-library/{react,dom} \
      @vitejs/plugin-react react react-dom react-router vite jsdom @standard-schema/spec arktype joi valibot @opentelemetry/api pino winston
  } | awk -F@ '{ name = substr($0, 1, 1) == "@" ? "@" $2 : $1 } !seen[name]++'
  exit 0
fi
# ESLint loads the nearest eslint.config.* of every folder it walks, also below an installed skill.
found="$(find "${skills}" -name node_modules -prune -o -name 'eslint.config.*' -print)"
[[ -z "${found}" ]] || { echo "FAIL: ESLint loads this from an installed skill; give it another name: ${found}" >&2; exit 1; }
project="$(cd "${1:?usage: lint-shipped.sh <project> [skill...] | --packages}" && pwd)"
shift
[[ -x "${project}/node_modules/.bin/eslint" ]] || { echo "FAIL: no eslint in ${project}/node_modules" >&2; exit 2; }
work="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "${work}"' EXIT
cd "${work}"
ln -s "${project}/node_modules" node_modules
printf '{"type":"module","private":true}\n' >package.json
: >copied.tsv

# put <skill> <from, relative to the skill> <to>   a file, or the content of a folder; remembers who ships each file
put() {
  local from="${skills}/$1/$2" file to
  [[ -e "${from}" ]] || { echo "FAIL: $1/$2 does not exist; change the layout in lint-shipped.sh" >&2; exit 2; }
  while IFS= read -r file; do
    to="$3${file#"${from}"}"
    [[ -d "${from}" || "$3" != */ ]] || to="$3${file##*/}"
    mkdir -p "$(dirname "${to}")"
    cp "${file}" "${to}"
    printf '%s\t%s\t%s\n' "$1" "${file#"${skills}/$1/"}" "${to}" >>copied.tsv
  done < <(find "${from}" -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.js' -o -name '*.mjs' -o -name '*.json' \) \
    -not -name package.json -not -path '*/node_modules/*')
}
move() { # <from> <to>   a copied file that the project keeps under another name
  mv "$1" "$2"
  awk -F '\t' -v OFS='\t' -v from="$1" -v to="$2" '$3 == to { next } $3 == from { $3 = to } { print }' copied.tsv >copied.new
  mv copied.new copied.tsv
}
auth=identity-provider-auth-contract
verifier() { put "${auth}" assets/typescript "$1" && put "${auth}" assets/contract "$1"; }
validation() { put schema-validation-zod-joi assets/src "$1/src" && put schema-validation-zod-joi assets/test "$1/test"; }
node_tsconfig() { # <folder>, extra compiler options
  mkdir -p "$1"
  cat >"$1/tsconfig.json" <<JSON
{
  "compilerOptions": {
    "module": "NodeNext", "moduleResolution": "NodeNext", "target": "ES2023", "lib": ["ES2023"], "types": ["node"], "strict": true,
    "noUncheckedIndexedAccess": true, "noEmit": true, "skipLibCheck": true, "allowJs": true${2:-}
  }
}
JSON
}
decorators=', "experimentalDecorators": true, "emitDecoratorMetadata": true, "strictPropertyInitialization": false'

put eslint-typescript-setup assets/eslint-flat-config.mjs ./
move ./eslint-flat-config.mjs eslint.config.mjs

# NestJS service with database, validation and logging
node_tsconfig nest "${decorators}"
for part in src test vitest.config.ts; do put nestjs-api-bootstrap "assets/${part}" "nest/${part}"; done
put nestjs-api-bootstrap assets/optional/database nest/src/database
perl -pi -e 's/^(  OPENAPI_ENABLED)/  DATABASE_URL: z.url(),\n  DB_POOL_MAX: z.coerce.number(),\n$1/' nest/src/config/env.ts # step 5 of that skill
verifier nest/src/auth
validation nest
put schema-validation-zod-joi assets/examples nest/test/validation
put schema-validation-zod-joi assets/examples/joi nest/test/validation/joi17 # the row for Joi below 18
move nest/test/validation/libraries.all.ts nest/test/validation/libraries.ts
move nest/test/validation/nestjs/parse.pipe.ts nest/src/common/parse.pipe.ts
put structured-logging-pino-winston assets/src/logging nest/src/logging
for part in http nestjs; do put structured-logging-pino-winston "assets/optional/${part}" nest/src/logging; done
put vitest-jest-unit-integration-testing assets/integration nest/test/integration
put postgresql-migrations-orm assets/client.ts nest/src/db/
put postgresql-migrations-orm assets/client.int.test.mjs nest/src/db/
put postgresql-migrations-orm assets/seed.mjs nest/db/
put postgresql-migrations-orm assets/drizzle.config.ts nest/
put postgresql-migrations-orm assets/prisma.config.ts nest/
put env-secrets-management assets/env.ts nest/src/
node_tsconfig node
put vitest-jest-unit-integration-testing assets/vitest.config.ts node/
put vitest-jest-unit-integration-testing assets/jest.config.mjs node/

# Bun service with validation and logging; gateway with the login module inside; login module as its own service
put bun-elysia-api-bootstrap assets api
verifier api/src/auth
validation api
put schema-validation-zod-joi assets/examples/zod api/test/validation/zod
for part in logger redact pino logger.conformance.test; do put structured-logging-pino-winston "assets/src/logging/${part}.ts" api/src/logging/; done
perl -0pi -e 's/^.*[wW]inston.*\n//mg' api/src/logging/logger.conformance.test.ts # step 2 of that skill
put structured-logging-pino-winston assets/optional/elysia api/src/logging
put elysia-api-gateway-bootstrap assets gateway
verifier gateway/src/auth
put "${auth}" assets/auth-module/src gateway/src/auth
put "${auth}" assets/auth-module auth
verifier auth/src
mkdir -p 'bff/src/app/api/v1/auth/[action]'
move auth/adapters/next-route.ts 'bff/src/app/api/v1/auth/[action]/route.ts'
put "${auth}" assets/auth-module/src bff/src/lib/auth
verifier bff/src/lib/auth
cat >bff/tsconfig.json <<'JSON'
{
  "compilerOptions": {
    "module": "ESNext", "moduleResolution": "bundler", "target": "ES2023", "lib": ["ES2023", "DOM", "DOM.Iterable"], "types": ["node"],
    "strict": true, "noUncheckedIndexedAccess": true, "noEmit": true, "skipLibCheck": true, "paths": { "@/*": ["./src/*"] }
  }
}
JSON

# Browser app, with both end-to-end runners
put react-vite-spa-bootstrap assets web
put "${auth}" assets/contract/auth-contract.ts web/src/lib/auth/
put cypress-web-e2e assets/cypress web/cypress
put cypress-web-e2e assets/cypress.config.ts web/
put playwright-web-e2e assets/e2e web/e2e
put playwright-web-e2e assets/playwright.config.ts web/
node_tsconfig web/e2e
perl -pi -e 's/"lib": \["ES2023"\]/"lib": ["ES2023", "DOM", "DOM.Iterable"]/' web/e2e/tsconfig.json

# Repository scripts
for skill in vitest-jest-unit-integration-testing database-migration-safety postgresql-migrations-orm github-actions-ci-cd \
  env-secrets-management engineering-docs-adr-runbooks cypress-web-e2e structured-logging-pino-winston; do put "${skill}" scripts scripts; done
put repository-hygiene scripts/list-installed-skills.mjs scripts/
put completion-verification scripts/installed-skills.mjs scripts/
put toolchain-version-pinning assets/check-toolchain.mjs scripts/
put engineering-contract assets scripts

# One package at a time, as scripts/verify.d/20-lint.sh does. First as copied, then after the one lint:fix of step 3.
run() { node_modules/.bin/eslint "$2" --max-warnings 0 --no-error-on-unmatched-pattern ${3:+"$3"} --format json -o "$1" || (($? == 1)); }
for part in eslint.config.mjs nest node api gateway auth bff web scripts; do
  run "${part}.before.json" "${part}"
  run "${part}.after.json" "${part}" --fix
done

node - "${skills}" "$@" <<'JS'
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const [root, ...only] = process.argv.slice(2);
const rows = readFileSync('copied.tsv', 'utf8').trim().split('\n').map((l) => l.split('\t'));
const source = new Map(rows.map(([skill, from, to]) => [path.resolve(to), { skill, from }]));
const code = /\.(ts|tsx|js|mjs)$/;
const tally = new Map([...new Set(rows.map(([s]) => s))].sort().map((s) => [s, { files: new Set(), auto: 0, errors: 0 }]));
const problems = new Map(); // a file that goes into two projects is one problem when the finding is the same
let missing = 0;
for (const pass of ['after', 'before']) {
  for (const name of readdirSync('.').filter((f) => f.endsWith(`.${pass}.json`))) {
    for (const { filePath, messages } of JSON.parse(readFileSync(name, 'utf8'))) {
      const from = source.get(filePath);
      if (!from) { console.error(`FAIL: ${filePath} has no known owner`); missing += 1; continue; }
      const row = tally.get(from.skill);
      row.files.add(from.from);
      for (const m of messages) {
        if (pass === 'before' && !m.fix) continue; // the second pass reports what lint:fix leaves
        const text = `${from.skill}/${from.from}:${m.line} ${m.ruleId ?? 'parse'}: ${m.message.split('\n')[0]}${pass === 'before' ? ' (auto)' : ''}`;
        if (problems.has(text)) continue;
        problems.set(text, from.skill);
        row[pass === 'before' ? 'auto' : 'errors'] += 1;
      }
    }
  }
}
// A new file in a skill that is laid out here must be laid out too, or it would never be checked.
const known = new Set(rows.map(([s, f]) => `${s}/${f}`));
for (const [skill, t] of tally) {
  if (!existsSync(path.join(root, skill, 'assets')) || /^(repository-hygiene|completion-verification)$/.test(skill)) continue;
  for (const f of readdirSync(path.join(root, skill, 'assets'), { recursive: true }).map((x) => `assets/${x}`).filter((x) => code.test(x))) {
    if (known.has(`${skill}/${f}`) && t.files.has(f)) continue;
    console.error(`FAIL: ${skill}/${f} was not linted; add it to the layout`);
    missing += 1;
  }
}
for (const text of [...problems.keys()].sort()) console.log(text);
for (const [skill, t] of tally) console.log(`${String(t.files.size).padStart(4)} files ${String(t.auto).padStart(4)} auto ${String(t.errors).padStart(4)} errors  ${skill}`);
const others = readdirSync(root).filter((s) => !tally.has(s) && existsSync(path.join(root, s, 'assets')) && readdirSync(path.join(root, s, 'assets'), { recursive: true }).some((f) => code.test(String(f))));
console.log(`not laid out here, so not checked: ${others.join(', ')}`);
for (const s of only) if (!tally.has(s)) { console.error(`FAIL: ${s} is not laid out here`); missing += 1; }
const failing = [...tally].filter(([s, t]) => t.errors && (only.length === 0 || only.includes(s))).map(([s]) => s);
if (missing || failing.length) { console.error(`FAIL: ${failing.join(', ') || 'layout'}`); process.exit(1); }
console.log('OK');
JS
