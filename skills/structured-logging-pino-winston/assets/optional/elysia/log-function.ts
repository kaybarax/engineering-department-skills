// Gives code that expects `log(entry)` (such as the `log` dependency of an Elysia createApp) the logging port.
import type { LogFields, Logger, LogLevel } from './logger.js';

const LEVELS: readonly unknown[] = ['debug', 'info', 'warn', 'error'] satisfies LogLevel[];

export const toLogFunction =
  (logger: Logger, defaultMessage = 'request') =>
  ({ level, msg, ...fields }: LogFields): void => {
    const at = LEVELS.includes(level) ? (level as LogLevel) : 'info';
    logger[at](typeof msg === 'string' ? msg : defaultMessage, fields);
  };
