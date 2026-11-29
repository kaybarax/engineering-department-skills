export type Log = (entry: Record<string, unknown>) => void;

/** The log line of engineering-contract. Used when no log is passed in; pass the service's own logger where there is one. */
export function contractLog(service: string): Log {
  return ({ level, msg, ...fields }) => {
    const known = typeof level === 'string' && /^(?:debug|info|warn|error)$/.test(level) ? level : 'info';
    console.log(JSON.stringify({ ...fields, time: new Date().toISOString(), level: known, service, msg }));
  };
}
