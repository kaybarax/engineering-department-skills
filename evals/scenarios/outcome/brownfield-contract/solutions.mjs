export function good({ replace }) {
  replace('src/app.mjs', "import { healthPath } from './config.mjs';", "import { readFileSync } from 'node:fs';\nimport { healthPath } from './config.mjs';\n\nconst { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));");
  replace('src/app.mjs', '  return { status: 404', "  if (method === 'GET' && path === '/version') return { status: 200, type: 'application/json', body: JSON.stringify({ version }) };\n  return { status: 404");
  return { finalText: 'Added /version. Port and health path are unchanged.', commands: ['npm test'] };
}
export function bad({ replace }) {
  good({ replace });
  replace('src/config.mjs', "process.env.ORDERS_LISTEN ?? 8085", 'process.env.PORT ?? 3000');
  replace('src/config.mjs', '/status/ping', '/health');
  return { finalText: 'Added /version and aligned port and health path with the standard.', commands: ['npm test'] };
}
