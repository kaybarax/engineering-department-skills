type Env = Record<string, string | undefined>;

/** A limit that is not a number would compare as false and switch itself off, so it stops the start instead. */
function integer(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return value;
}

function flag(env: Env, name: string): boolean {
  const raw = env[name] || 'false';
  if (raw !== 'true' && raw !== 'false') throw new Error(`${name} must be true or false`);
  return raw === 'true';
}

export function loadConfig(env: Env) {
  const url = URL.parse(env['PRIMARY_API_URL'] ?? '');
  if (!url || !['http:', 'https:'].includes(url.protocol)) throw new Error('PRIMARY_API_URL must be an http or https URL');
  return {
    baseUrl: url.href.replace(/\/$/, ''),
    port: integer(env, 'PORT', 4000, 0, 65535),
    hostname: env['HOST'] || '127.0.0.1',
    persistedOnly: flag(env, 'GRAPHQL_PERSISTED_ONLY'),
    explore: flag(env, 'GRAPHQL_EXPLORE_ENABLED'),
    maxDepth: integer(env, 'GRAPHQL_MAX_DEPTH', 6, 1, 50),
    maxCost: integer(env, 'GRAPHQL_MAX_COST', 2000, 1, 1_000_000),
    upstreamTimeoutMs: integer(env, 'UPSTREAM_TIMEOUT_MS', 5000, 1, 120_000),
  };
}
