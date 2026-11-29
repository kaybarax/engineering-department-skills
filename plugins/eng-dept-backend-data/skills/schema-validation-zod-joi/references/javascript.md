# Plain JavaScript projects

Checked with Jest 30.5.2 and Vitest 5.1.2 in a package with `"type": "commonjs"`, TypeScript 7.0.2, with the Zod and the Joi files. TypeScript is only needed for this step; it is not added to the project. `--noCheck` is used because the types were checked before shipping and the project may have none.

Run in the folder of the service. Put the files of Greenfield step 3 into `validation-ts/src/validation/` and `validation-ts/test/validation/` instead of `src/` and `test/`, set up `libraries.ts` there, then compile and remove that folder. The output is readable JavaScript; commit it. Existing files with the same names would be overwritten: look first.

**Jest, CommonJS.** Use Jest's globals. An import of them compiles to `(0, globals_1.it)(...)`, which `test-integrity.mjs` cannot recognise as a test.

```bash
find validation-ts -name '*.test.ts' -exec perl -ni -e "print unless /from 'vitest';/" {} +
npx -y -p typescript@<verify: latest stable typescript> tsc --noCheck --allowJs --target es2023 --module nodenext --rootDir validation-ts --outDir . $(find validation-ts -name '*.[jt]s')
rm -r validation-ts
```

**Vitest, CommonJS or ESM.** The service's code follows the package type. The tests stay ESM, because `require('vitest')` fails.

```bash
npx -y -p typescript@<verify: latest stable typescript> tsc --noCheck --allowJs --target es2023 --module nodenext --rootDir validation-ts --outDir . $(find validation-ts/src -name '*.[jt]s')
npx -y -p typescript@<verify: latest stable typescript> tsc --noCheck --allowJs --target es2023 --module esnext --moduleResolution bundler --rootDir validation-ts --outDir . $(find validation-ts/test -name '*.[jt]s')
rm -r validation-ts
```

`include` and `coverage.include` of the runner's config must list `.js` files: the Vitest config of `vitest-jest-unit-integration-testing` lists only TypeScript.

Afterwards: the runner reports the conformance cases as passed, and `node scripts/test-integrity.mjs` has no findings, where the project has it.
