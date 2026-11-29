# Plain JavaScript project

For a service without TypeScript, CommonJS or ESM. The TypeScript files are compiled once, at copy time; the project keeps JavaScript. TypeScript itself is not installed. Checked 2026-11-29 with TypeScript 6.0.2 and 7.0.2, Vitest 5.1.2 (CommonJS and ESM) and Jest 30 (CommonJS): the whole suite passes.

1. Install as in step 1 of the procedure, plus `npm install --save-dev @types/node` (the compiler reads it).
2. Copy the files of steps 2 to 6 to `src/logging/`. Jest: in the tests replace `from 'vitest'` with `from '@jest/globals'`.
3. Compile in place. `nodenext` writes CommonJS or ESM according to `type` in `package.json`:
   ```bash
   compile() { npx --yes --package typescript@<verify: latest stable typescript> -- tsc --module nodenext --target es2023 --strict --skipLibCheck --types node --outDir src/logging --rootDir src/logging "$@"; }
   compile $(ls src/logging/*.ts | grep -v '\.test\.ts$') && rm $(ls src/logging/*.ts | grep -v '\.test\.ts$')   # Vitest: the tests stay .ts, it reads them without TypeScript
   compile src/logging/*.ts && rm src/logging/*.ts                                                                # Jest: the tests are compiled too
   ```
   Run one of the two last lines. Delete only the copies you made in step 2.
4. Run the tests: `npx vitest run src/logging` or `npx jest src/logging`, and `node --test scripts/check-log-line.test.mjs scripts/find-log-calls.test.mjs`. `.mjs` scripts run as they are in a CommonJS project.
5. Use it: `const { createLogger, optionsFromEnv } = require('./logging/logger.js')`.

`check-log-line.test.mjs` skips the comparison with `redact.ts`, which is not there any more. To update the skill's files, repeat from step 2; do not edit the output.

NestJS: the decorators in `logging.module.ts` also need `--experimentalDecorators --emitDecoratorMetadata`. Not run in plain JavaScript.
