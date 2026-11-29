// Pino behind the logging port. The only file that imports pino.
import { destination, pino, stdTimeFunctions } from 'pino';

import type { BackendFactory } from './logger.js';

export const pinoBackend: BackendFactory = ({ service, stream }) => {
  const log = pino(
    {
      level: 'debug', // the port filters by LOG_LEVEL
      base: { service }, // no pid, no hostname
      timestamp: stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) }, // Pino writes a number by default
      serializers: { err: (value: unknown) => value }, // already reduced to the allowlist
    },
    // Synchronous, so that no line is lost when the process exits.
    stream ?? destination({ dest: 1, sync: true }),
  );
  return {
    write(level, { msg, ...record }) {
      // Pino takes { method, headers, socket } for an HTTP request and nests it.
      if ('socket' in record) delete record['socket'];
      log[level](record, String(msg));
    },
  };
};
