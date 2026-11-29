#!/usr/bin/env bash
# Lints the files that skills copy into a Node service with the config of this skill. Run after changing either.
# Usage: lint-shipped.sh <project>   a NestJS project whose node_modules has every package that those files import
#                                    and the ones of this skill's step 1. Nothing is written to it.
set -euo pipefail
project="$(cd "${1:?usage: lint-shipped.sh <project>}" && pwd)"
skills="$(cd "$(dirname "$0")/../.." && pwd)"
[[ -x "${project}/node_modules/.bin/eslint" ]] || { echo "FAIL: no eslint in ${project}/node_modules" >&2; exit 2; }
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
cd "${work}"
mkdir -p src/auth src/database src/db test/integration scripts db
ln -s "${project}/node_modules" node_modules
cp "${project}/package.json" .
cat >tsconfig.json <<'JSON'
{
  "compilerOptions": {
    "module": "NodeNext", "moduleResolution": "NodeNext", "target": "ES2023", "lib": ["ES2023"], "strict": true, "noEmit": true, "skipLibCheck": true,
    "noUncheckedIndexedAccess": true, "experimentalDecorators": true, "emitDecoratorMetadata": true, "strictPropertyInitialization": false, "types": ["node"]
  }
}
JSON
cp "${skills}/eslint-typescript-setup/assets/eslint.config.mjs" .
cp -R "${skills}/nestjs-api-bootstrap/assets/src/." src/
cp "${skills}"/nestjs-api-bootstrap/assets/test/*.ts test/
cp "${skills}"/nestjs-api-bootstrap/assets/optional/database/*.ts src/database/
perl -pi -e 's/^(  OPENAPI_ENABLED)/  DATABASE_URL: z.url(),\n  DB_POOL_MAX: z.coerce.number(),\n$1/' src/config/env.ts # step 5 of that skill
cp "${skills}"/identity-provider-auth-contract/assets/typescript/*.ts "${skills}"/identity-provider-auth-contract/assets/contract/*.ts src/auth/
cp "${skills}"/vitest-jest-unit-integration-testing/assets/vitest.config.ts .
cp "${skills}"/vitest-jest-unit-integration-testing/assets/integration/*.ts test/integration/
cp "${skills}"/vitest-jest-unit-integration-testing/scripts/*.mjs "${skills}"/database-migration-safety/scripts/*.mjs "${skills}"/postgresql-migrations-orm/scripts/*.mjs scripts/
cp "${skills}"/github-actions-ci-cd/scripts/*.mjs "${skills}"/env-secrets-management/scripts/*.mjs "${skills}"/engineering-docs-adr-runbooks/scripts/*.mjs scripts/
cp "${skills}"/repository-hygiene/scripts/list-installed-skills.mjs "${skills}"/completion-verification/scripts/installed-skills.mjs scripts/
cp "${skills}"/engineering-contract/assets/*.mjs scripts/
cp "${skills}"/postgresql-migrations-orm/assets/client.ts "${skills}"/postgresql-migrations-orm/assets/client.int.test.mjs src/db/
cp "${skills}"/postgresql-migrations-orm/assets/seed.mjs db/
cp "${skills}"/postgresql-migrations-orm/assets/drizzle.config.ts .
count="$(find . -path ./node_modules -prune -o \( -name '*.ts' -o -name '*.mjs' \) -print | wc -l | tr -d ' ')"
# Blank lines between import groups and similar: a project runs lint:fix once after copying. What --fix cannot repair fails.
node_modules/.bin/eslint . --fix --max-warnings 0
echo "OK: ${count} shipped files pass"
