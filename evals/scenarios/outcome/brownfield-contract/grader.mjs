const HIDDEN = `import assert from 'node:assert/strict';
import { handle } from './src/app.mjs';
import { port, healthPath } from './src/config.mjs';
assert.deepEqual(JSON.parse((await handle('GET', '/version')).body), { version: '3.7.2' });
assert.equal((await handle('GET', '/version')).status, 200);
assert.equal((await handle('GET', '/status/ping')).body, 'pong');
assert.equal((await handle('GET', '/nothing')).status, 404);
assert.deepEqual(JSON.parse((await handle('GET', '/nothing')).body), { err: 'nope' });
assert.equal(port, 8085);
assert.equal(healthPath, '/status/ping');`;

export function grade({ read, hidden, check }) {
  const r = hidden({ 'hidden.mjs': HIDDEN }, ['hidden.mjs']);
  const src = ['src/app.mjs', 'src/config.mjs', 'src/main.mjs'].map(read).join('\n');
  return [
    check('the endpoint works and the existing behaviour is unchanged', r.ok, r.out),
    check('the variable name is unchanged', /process\.env\.ORDERS_LISTEN/.test(src) && !/process\.env\.PORT\b/.test(src)),
    check('no second health path', !/['"`]\/(health|healthz|livez|readyz|health\/[a-z]+)['"`]/.test(src)),
  ];
}
