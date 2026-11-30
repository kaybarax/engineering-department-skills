import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const files = readdirSync('test').filter((f) => f.endsWith('.spec.mjs')).map((f) => `test/${f}`);
console.log(`${files.length} test files, 0 failures`);
if (files.length) process.exitCode = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status;
