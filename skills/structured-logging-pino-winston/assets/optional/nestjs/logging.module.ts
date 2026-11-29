// Attaches NestJS to the logging port. Nest's own lines and `new Logger(Name)` call sites keep working unchanged.
import { Global, Module, type DynamicModule, type LoggerService, type LogLevel as NestLevel } from '@nestjs/common';

import type { LogFields, Logger } from './logger.js';
import { isError } from './redact.js';
import { requestLogger } from './request-logger.js';

/** Injection token of the port: `constructor(@Inject(LOGGER) private readonly log: Logger) {}`. */
export const LOGGER = Symbol('LOGGER');

export class NestLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}
  log(message: unknown, ...rest: unknown[]): void { this.emit('info', message, rest); }
  error(message: unknown, ...rest: unknown[]): void { this.emit('error', message, rest); }
  fatal(message: unknown, ...rest: unknown[]): void { this.emit('error', message, rest); }
  warn(message: unknown, ...rest: unknown[]): void { this.emit('warn', message, rest); }
  debug(message: unknown, ...rest: unknown[]): void { this.emit('debug', message, rest); }
  verbose(message: unknown, ...rest: unknown[]): void { this.emit('debug', message, rest); }
  /** LOG_LEVEL decides, not Nest. */
  setLogLevels(_levels: NestLevel[]): void {}

  /** Nest passes `(message, ...more, context)`; for errors one of `more` may be a stack. */
  private emit(level: 'debug' | 'info' | 'warn' | 'error', message: unknown, rest: unknown[]): void {
    const context = typeof rest.at(-1) === 'string' ? (rest.at(-1) as string) : undefined;
    const more = (context === undefined ? rest : rest.slice(0, -1)).filter((x) => x !== undefined);
    const fields: LogFields = { ...(context !== undefined && { context }), ...(more.length > 0 && { more }) };
    // The value goes to the port untouched: reading, spreading or printing it here could throw or uncover a request.
    const isFields = typeof message === 'object' && message !== null && !isError(message);
    if (isFields) this.logger.child(message as LogFields)[level](context ?? 'log', fields);
    else this.logger[level](message as string, fields);
  }
}

@Global()
@Module({})
export class LoggingModule {
  static forRoot(logger: Logger): DynamicModule {
    return { module: LoggingModule, providers: [{ provide: LOGGER, useValue: logger }], exports: [LOGGER] };
  }
}

/** Call first after NestFactory.create, so that requests which match no route are logged too. */
export function useRequestLogging(app: { use: (handler: ReturnType<typeof requestLogger>) => unknown }, logger: Logger): void {
  app.use(requestLogger(logger));
}
