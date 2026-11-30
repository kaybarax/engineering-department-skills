# CI

`npm run ci` on every push. It needs nothing but Node and bash 3.2 (the build machines are Macs). Everything below `packages/` and `services/` has tests. Test files end in `.test.mjs`, the ones of older services in `.spec.mjs`; some services keep them in folders below `test/`.

The dashboard shows `tmp/ci.log`.
