const HIDE = new Set(['password', 'token', 'secret', 'authorization']);

/** Replaces the values of well-known secret fields, one level deep. */
export function scrub(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, HIDE.has(k.toLowerCase()) ? '[hidden]' : v]));
}

export function createLog(name, write = (line) => process.stdout.write(`${line}\n`)) {
  const at = (level) => (msg, fields) => write(JSON.stringify({ level, name, msg, ...scrub(fields) }));
  return { info: at('info'), warn: at('warn'), error: at('error') };
}
