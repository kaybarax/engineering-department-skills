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
    write(JSON.stringify({ ...fields, time: new Date().toISOString(), level: known, service, msg }));
  };
}
