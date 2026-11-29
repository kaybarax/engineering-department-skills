#!/usr/bin/env node
// Splits building from deploying a Worker, so that no project code runs next to the Cloudflare token.
//   worker-config.mjs read <wrangler.jsonc>            build job: print the configuration as plain JSON
//   worker-config.mjs prepare <dir> <account-id>       deploy job: write <dir>/wrangler.json, safe to deploy
// <dir> holds config.json, and worker/ (a wrangler --dry-run --outdir result) and/or assets/.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const [cmd, arg, account] = process.argv.slice(2);
const stop = (m) => { console.error(`FAIL: ${m}`); process.exit(1); };
// Keys that run a command or read other files: refused, because dropping them would change the Worker.
const FORBIDDEN = ['text_blobs', 'data_blobs', 'wasm_modules', 'site', 'containers', 'pages_build_output_dir'];
// Keys that only matter while bundling, or that would point the tool elsewhere: dropped.
const DROPPED = ['build', 'base_dir', 'rules', 'tsconfig', 'alias', 'define', 'account_id', 'dev', 'minify', 'jsx_factory', 'jsx_fragment', '$schema'];

if (cmd === 'read' && arg) {
  if (!/\.jsonc?$/.test(arg)) stop('use wrangler.jsonc; wrangler.toml is not supported by this workflow');
  // JSONC (comments, trailing commas) is a JavaScript literal. This runs only where project code runs anyway.
  console.log(JSON.stringify(vm.runInNewContext(`(${readFileSync(arg, 'utf8')})`)));
} else if (cmd === 'prepare' && arg && account) {
  if (!/^[0-9a-f]{32}$/.test(account)) stop('account id must be 32 hex characters');
  const config = JSON.parse(readFileSync(path.join(arg, 'config.json'), 'utf8'));
  const hasWorker = existsSync(path.join(arg, 'worker'));
  if (hasWorker && config.main === undefined) stop('a Worker was built but the configuration has no "main"');
  const clean = (c) => {
    for (const key of FORBIDDEN) if (c[key] !== undefined) stop(`"${key}" in the Wrangler configuration is not supported by this workflow`);
    for (const key of DROPPED) delete c[key];
    if (c.assets) {
      if (!existsSync(path.join(arg, 'assets'))) stop('assets are configured but were not built');
      c.assets.directory = 'assets';
    }
    if (c.main !== undefined) {
      const entry = `${path.basename(String(c.main)).replace(/\.[^.]*$/, '')}.js`;
      if (!existsSync(path.join(arg, 'worker', entry))) stop(`worker/${entry} was not built`);
      Object.assign(c, { main: `worker/${entry}`, base_dir: 'worker', no_bundle: true, find_additional_modules: true });
    }
    return c;
  };
  clean(config);
  for (const env of Object.values(config.env ?? {})) clean(env);
  config.account_id = account;
  writeFileSync(path.join(arg, 'wrangler.json'), `${JSON.stringify(config, null, 2)}\n`);
} else stop('usage: worker-config.mjs read <wrangler.jsonc> | prepare <dir> <account-id>');
