#!/usr/bin/env node
// Default-deny gate for reset, seed, down-migrate and wipe commands.
// Usage: node destructive-guard.mjs --url-env VAR [--url-env VAR ...] -- command [args...]
// Runs the command only if APP_ENV is exactly "local" or "test" AND every host in every named
// connection URL is loopback or listed by exact name in DESTRUCTIVE_ALLOWED_HOSTS (comma-separated
// single-label names such as a compose service, or host.docker.internal).
// Exit 78 = refused. Otherwise the command's own exit code.
// It reads text only: it cannot see that localhost is an SSH tunnel or port-forward to production.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ENVS = new Set(['local', 'test']);
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const SCHEMES = new Set(['postgres', 'postgresql', 'mongodb', 'redis', 'rediss', 'mysql', 'http', 'https']);
// Parameters that send the client somewhere other than the host in the URL.
const REDIRECTING_PARAMS = /^(host|hostaddr|port|service|servicefile|proxyhost|proxyport|socket|unix_socket|socketpath)$/i;
// libpq reads these even when the URL names a host.
const REDIRECTING_ENV = ['PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE'];

function allowedHosts(env) {
  const hosts = new Set(LOOPBACK);
  for (const raw of (env.DESTRUCTIVE_ALLOWED_HOSTS ?? '').split(',')) {
    const name = raw.trim().toLowerCase();
    if (!name) continue;
    if (!/^[a-z][a-z0-9_-]*$/.test(name) && name !== 'host.docker.internal') {
      throw new Error(`DESTRUCTIVE_ALLOWED_HOSTS entry "${name}" is not a single-label name`);
    }
    hosts.add(name);
  }
  return hosts;
}

/** Throws with a reason (never the URL, which holds a password) unless the target is disposable. */
export function assertDisposable(url, env = process.env) {
  if (!ENVS.has(env.APP_ENV)) throw new Error(`APP_ENV must be local or test, got ${env.APP_ENV ? `"${env.APP_ENV}"` : 'nothing'}`);
  for (const name of REDIRECTING_ENV) if (env[name]) throw new Error(`${name} is set and can redirect the connection`);
  if (typeof url !== 'string' || url === '') throw new Error('connection URL is empty');
  if (/[\s\\\p{Cc}#]/u.test(url)) throw new Error('connection URL contains whitespace, a backslash, # or a control character');
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?]*)([^?]*)(?:\?(.*))?$/i.exec(url);
  if (!match) throw new Error('connection URL is not in scheme://host form');
  const [, scheme, authority, path, query = ''] = match;
  if (!SCHEMES.has(scheme.toLowerCase())) throw new Error(`scheme "${scheme}" is not allowed (mongodb+srv resolves its hosts in DNS)`);
  if (path.includes('@')) throw new Error('"@" after the host; percent-encode it');
  const parts = authority.split('@');
  if (parts.length > 2) throw new Error('more than one "@"; percent-encode it in the password');
  for (const pair of query.split('&')) {
    let key = pair.split('=')[0];
    try { key = decodeURIComponent(key); } catch { throw new Error('malformed query string'); }
    if (REDIRECTING_PARAMS.test(key.trim())) throw new Error(`query parameter "${key}" can redirect the connection`);
  }
  const allowed = allowedHosts(env);
  for (const entry of parts.at(-1).split(',')) {
    const host = /^(\[[0-9a-f:]+\]|[a-z0-9._-]+)(?::\d{1,5})?$/i.exec(entry)?.[1].toLowerCase();
    if (!host) throw new Error('empty or unparseable host');
    if (!allowed.has(host)) throw new Error(`host "${host}" is not on the allowlist`);
  }
}

function main(argv, env) {
  const split = argv.indexOf('--');
  const head = split < 0 ? argv : argv.slice(0, split);
  const command = split < 0 ? [] : argv.slice(split + 1);
  const names = [];
  for (let i = 0; i < head.length; i += 2) {
    if (head[i] !== '--url-env' || !head[i + 1]) throw new Error(`unexpected argument "${head[i]}"`);
    names.push(head[i + 1]);
  }
  if (!names.length || !command.length) throw new Error('usage: --url-env VAR [...] -- command [args...]');
  for (const name of names) {
    try { assertDisposable(env[name], env); } catch (error) { throw new Error(`${name}: ${error.message}`, { cause: error }); }
  }
  const result = spawnSync(command[0], command.slice(1), { stdio: 'inherit', env });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = main(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(`REFUSED: ${error.message}`);
    process.exitCode = 78;
  }
}
