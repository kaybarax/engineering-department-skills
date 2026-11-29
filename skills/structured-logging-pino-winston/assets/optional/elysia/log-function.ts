// Gives code that expects `log(entry)` (such as the `log` dependency of an Elysia createApp) the logging port.
import { fieldsOf, type LogFields, type Logger, type LogLevel } from './logger.js';

const LEVELS: readonly unknown[] = ['debug', 'info', 'warn', 'error'] satisfies LogLevel[];

export const toLogFunction =
  (logger: Logger, defaultMessage = 'request') =>
  (entry: LogFields): void => {
    const { level, msg, ...fields } = fieldsOf(entry);
    const at = LEVELS.includes(level) ? (level as LogLevel) : 'info';
    logger[at](typeof msg === 'string' ? msg : defaultMessage, fields);
  };
