const RANK = { debug: 0, info: 1, warn: 2, error: 3 } as const;
export type LogLevel = keyof typeof RANK;
export const LOG_LEVELS = Object.keys(RANK) as LogLevel[];
export type Log = (entry: Record<string, unknown>) => void;

/**
 * The log line of engineering-contract, one JSON object per call. `entry.level` defaults to info, `entry.msg` to request.
 * It redacts nothing: pass named fields, never headers or bodies. `structured-logging-pino-winston` replaces it.
 */
export function createLog(service: string, minimum: LogLevel, write: (line: string) => void = console.log): Log {
  return ({ level, msg = 'request', ...fields }) => {
    const known = typeof level === 'string' && Object.hasOwn(RANK, level) ? (level as LogLevel) : 'info';
    if (RANK[known] < RANK[minimum]) return;
    const owned = { time: new Date().toISOString(), level: known, service, msg: msg instanceof Error ? msg.message : msg };
    let line: string;
    try {
      line = toJson({ ...fields, ...(msg instanceof Error && { err: msg }), ...owned });
    } catch {
      line = JSON.stringify({ ...owned, msg: typeof owned.msg === 'string' ? owned.msg : 'log entry', unreadable: true });
    }
    write(line);
  };
}

/** Also takes BigInt and loops. Of an error only these four: the rest of an HTTP client's error holds headers and bodies. */
function toJson(line: Record<string, unknown>): string {
  const path: unknown[] = [];
  return JSON.stringify(line, function (this: Record<string, unknown>, key: string, value: unknown) {
    while (path.length > 0 && path.at(-1) !== this) path.pop();
    if (typeof value === 'bigint') return String(value);
    const original = this[key]; // `value` is what toJSON made of it
    const item = original instanceof Error ? briefly(original) : value;
    if (typeof item !== 'object' || item === null) return item;
    if (path.includes(item)) return '[Circular]';
    path.push(item);
    return item;
  });
}

function briefly({ name, message, stack, code }: Error & { code?: unknown }): Record<string, unknown> {
  return { name, message, stack, code: typeof code === 'string' || typeof code === 'number' ? code : undefined };
}
