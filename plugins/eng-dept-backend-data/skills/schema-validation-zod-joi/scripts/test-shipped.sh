#!/usr/bin/env bash
# For maintainers of this skill: type-checks and tests every file it ships, against all supported libraries.
# Usage: test-shipped.sh <project>   node_modules with typescript, vitest, @types/node, @types/express,
#                                    @standard-schema/spec, zod, joi (18),
#                                    joi17 (npm:joi@17), valibot, arktype, @nestjs/{common,core,platform-express,testing},
#                                    class-validator, class-transformer, reflect-metadata, rxjs. Nothing is written to it.
set -euo pipefail
project="$(cd "${1:?usage: test-shipped.sh <project>}" && pwd)"
skill="$(cd "$(dirname "$0")/.." && pwd)"
[[ -x "${project}/node_modules/.bin/vitest" ]] || { echo "FAIL: no vitest in ${project}/node_modules" >&2; exit 2; }
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
cd "${work}"
ln -s "${project}/node_modules" node_modules
echo '{"type":"module","private":true}' >package.json
cp -R "${skill}/assets/src" "${skill}/assets/test" .
mkdir -p src/common test/validation/joi17
cp -R "${skill}/assets/examples/." test/validation/
mv test/validation/libraries.all.ts test/validation/libraries.ts
mv test/validation/nestjs/parse.pipe.ts src/common/
cp "${skill}/../nestjs-api-bootstrap/assets/src/common/error.filter.ts" src/common/
for file in test/validation/joi/*; do
  sed "s/from 'joi'/from 'joi17'/" "${file}" >"test/validation/joi17/${file##*/}"
done
cat >tsconfig.json <<'JSON'
{
  "compilerOptions": {
    "module": "NodeNext", "moduleResolution": "NodeNext", "target": "ES2023", "lib": ["ES2023"], "types": ["node"], "noEmit": true,
    "strict": true, "noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": true, "noImplicitOverride": true,
    "noPropertyAccessFromIndexSignature": false, "verbatimModuleSyntax": true, "skipLibCheck": true, "allowJs": true, "checkJs": true,
    "experimentalDecorators": true
  }
}
JSON
cat >vitest.config.ts <<'JS'
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['test/**/*.test.ts'], passWithNoTests: false, allowOnly: false, expect: { requireAssertions: true } } });
JS
node_modules/.bin/tsc -p .
node_modules/.bin/vitest run
bash "${skill}/scripts/find-unvalidated-input.test.sh"
# Code in the references is copied from shipped files: every fenced block must be found in one of them.
node --input-type=module - "${skill}" <<'JS'
import { readFileSync, readdirSync } from 'node:fs';
const root = process.argv[2];
const read = (dir, ext) => readdirSync(`${root}/${dir}`, { recursive: true }).filter((f) => ext.test(f)).map((f) => [f, readFileSync(`${root}/${dir}/${f}`, 'utf8')]);
const shipped = read('assets', /\.(ts|js)$/).map(([, text]) => text);
let blocks = 0;
for (const [name, text] of read('references', /\.md$/)) {
  for (const [, code] of text.matchAll(/^```(?:ts|js)\n([\s\S]*?)^```/gm)) {
    blocks += 1;
    if (!shipped.some((s) => s.includes(code.trimEnd()))) throw new Error(`references/${name}: not in a shipped file:\n${code}`);
  }
}
if (blocks === 0) throw new Error('no code blocks found in references/');
console.log(`OK: ${blocks} code blocks in references match shipped files`);
JS
