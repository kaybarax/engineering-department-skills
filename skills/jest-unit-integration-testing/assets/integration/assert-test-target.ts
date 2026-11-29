// Default deny: call before any reset, seed, truncate or migration in tests.
// Same rules as destructive-guard.mjs in database-migration-safety: APP_ENV local or test, and every host
// loopback or a single-label name in DESTRUCTIVE_ALLOWED_HOSTS. Here the database must also be named *_test.
// It reads text only: it cannot see that localhost is a tunnel or port-forward to production.
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const SCHEMES = new Set(['postgres', 'postgresql', 'mongodb', 'redis', 'rediss', 'mysql', 'http', 'https']);
// Parameters that send some driver to another host or database than the one in the URL.
const REDIRECTING_PARAMS = /^(host|hostaddr|port|service|servicefile|proxyhost|proxyport|socket|unix_socket|socketpath|dbname|database|db)$/i;
// libpq reads these even when the URL names a host.
const REDIRECTING_ENV = ['PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE'];

function refuse(reason: string): never {
  throw new Error(`refusing: ${reason}`);
}

function decode(name: string, text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return refuse(`${name} has malformed percent-encoding`);
  }
}

function allowedHosts(): Set<string> {
  const hosts = new Set(LOOPBACK);
  for (const raw of (process.env['DESTRUCTIVE_ALLOWED_HOSTS'] ?? '').split(',')) {
    const host = raw.trim().toLowerCase();
    if (!host) continue;
    if (!/^[a-z][a-z0-9_-]*$/.test(host) && host !== 'host.docker.internal') {
      refuse(`DESTRUCTIVE_ALLOWED_HOSTS entry "${host}" is not a single-label name`);
    }
    hosts.add(host);
  }
  return hosts;
}

export function assertTestEnv(): void {
  const env = process.env['APP_ENV'];
  if (env !== 'local' && env !== 'test') refuse(`APP_ENV must be "local" or "test", got ${env ? `"${env}"` : 'nothing'}`);
}

/** Returns the URL, or throws a reason that never contains the URL (it holds a password). */
export function assertTestTarget(name: string, url: string | undefined): string {
  assertTestEnv();
  for (const key of REDIRECTING_ENV) if (process.env[key]) refuse(`${key} is set and can redirect the connection`);
  if (!url) refuse(`${name} is not set`);
  if (/[\s\\\x00-\x1f#]/.test(url)) refuse(`${name} contains whitespace, a backslash, # or a control character`);
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?]*)([^?]*)(?:\?(.*))?$/i.exec(url);
  if (!match) refuse(`${name} is not in scheme://host form`);
  const [, scheme = '', authority = '', path = '', query = ''] = match;
  if (!SCHEMES.has(scheme.toLowerCase())) refuse(`${name} scheme "${scheme}" is not allowed (mongodb+srv resolves its hosts in DNS)`);
  if (path.includes('@')) refuse(`${name} has "@" after the host; percent-encode it`);
  const parts = authority.split('@');
  if (parts.length > 2) refuse(`${name} has more than one "@"; percent-encode it in the password`);
  for (const pair of query.split('&')) {
    const key = decode(name, pair.split('=')[0] ?? '').trim();
    if (REDIRECTING_PARAMS.test(key)) refuse(`${name} overrides its target with ?${key}=`);
  }
  const allowed = allowedHosts();
  for (const entry of (parts.at(-1) ?? '').split(',')) {
    const host = /^(\[[0-9a-f:]+\]|[a-z0-9._-]+)(?::\d{1,5})?$/i.exec(entry)?.[1]?.toLowerCase();
    if (!host) refuse(`${name} has an empty or unparseable host`);
    if (!allowed.has(host)) refuse(`${name} host "${host}" is not on the allowlist`);
  }
  const database = decode(name, path.slice(1));
  if (!/(^|[_-])test([_-]|$)/.test(database) && !/^rediss?$/i.test(scheme)) {
    refuse(`${name} database "${database}" is not a *_test database`);
  }
  return url;
}
