import { healthPath } from './config.mjs';

/** Returns { status, type, body } for a request. */
export function handle(method, path) {
  if (method === 'GET' && path === healthPath) return { status: 200, type: 'text/plain', body: 'pong' };
  return { status: 404, type: 'application/json', body: JSON.stringify({ err: 'nope' }) };
}
