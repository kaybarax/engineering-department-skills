// The logging port. Feature code imports only this file; Pino or Winston sits behind a Backend.
// Redaction, trace IDs and "never throw" live here once, so every backend gets them.
import { isSpanContextValid, trace } from '@opentelemetry/api';

import { isError, sanitize, scrubText } from './redact.js';

const RANK = { debug: 0, info: 1, warn: 2, error: 3 } as const;
export type LogLevel = keyof typeof RANK;
export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  /** Pass the error as `{ err }`. */
  error(msg: string, fields?: LogFields): void;
  /** A logger that adds these fields to every line, for example `{ requestId }`. */
  child(fields: LogFields): Logger;
}

export interface BackendOptions {
  service: string;
  /** Default: the process's stdout. Tests pass their own stream. */
  stream?: NodeJS.WritableStream | undefined;
}
/** Adds `time`, `level` and `service` to the record and writes it as one JSON line. The record is plain, safe data. */
export interface Backend {
  write(level: LogLevel, record: LogFields): void;
}
export type BackendFactory = (options: BackendOptions) => Backend;
export interface LoggerOptions extends BackendOptions {
  level?: LogLevel | undefined;
}

/** Throws at start-up and names the variable. Call it once, in the composition root. */
export function optionsFromEnv(source: Record<string, string | undefined>): { service: string; level: LogLevel } {
  const service = source['OTEL_SERVICE_NAME'];
  if (!service) throw new Error('OTEL_SERVICE_NAME is not set');
  const level = source['LOG_LEVEL'] || 'info';
  if (!Object.hasOwn(RANK, level)) throw new Error(`LOG_LEVEL must be one of ${Object.keys(RANK).join(', ')}`);
  return { service, level: level as LogLevel };
}

const REQUEST_ID = /^[\w-]{8,128}$/;
const OWNED = new Set(['time', 'level', 'service', 'msg', 'trace_id', 'span_id']);

/** Caller fields as plain, redacted data. Keys of the contract get a trailing `_`, so a field cannot forge them. */
function safeFields(value: unknown): LogFields {
  if (value === undefined || value === null) return {};
  const isRecord = safely(() => typeof value === 'object' && !Array.isArray(value), false);
  const clean = sanitize(isError(value) ? { err: value } : isRecord ? value : { data: value });
  if (typeof clean !== 'object' || clean === null || Array.isArray(clean)) return { data: clean };
  const out: LogFields = {};
  for (const [key, v] of Object.entries(clean)) {
    if (key === 'requestId' && !(typeof v === 'string' && REQUEST_ID.test(v))) continue;
    set(out, OWNED.has(key) ? `${key}_` : key, v);
  }
  return out;
}

/** Plain assignment would run the `__proto__` setter. */
function set(target: LogFields, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
}

/**
 * A shallow copy for adapters that take an entry apart. Only a plain object is copied, each field read on its own.
 * Anything else (a request, a class instance, a proxy that throws) stays whole under `data`, for the redaction to judge.
 */
export function fieldsOf(entry: unknown): LogFields {
  return safely(() => {
    const proto: unknown = Object.getPrototypeOf(entry);
    if (proto !== Object.prototype && proto !== null) return { data: entry };
    const out: LogFields = {};
    for (const key of Object.keys(entry as object)) set(out, key, safely(() => (entry as LogFields)[key], '[Unreadable]'));
    return out;
  }, { data: '[Unreadable]' });
}

function safely<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function activeSpan(): LogFields {
  const span = trace.getActiveSpan()?.spanContext();
  return span && isSpanContextValid(span) ? { trace_id: span.traceId, span_id: span.spanId } : {};
}

/** Everything of a line except `time`, `level` and `service`. Never throws. An error as message becomes `err`. */
export function buildRecord(msg: unknown, fields?: unknown, bound: LogFields = {}): LogFields {
  if (isError(msg)) return buildRecord(safely(() => String(msg.message), '[unreadable message]'), { ...safely(() => safeFields(fields), {}), err: msg }, bound);
  const text = safely(() => (typeof msg === 'string' ? scrubText(msg) : scrubText(String(sanitize(msg)))), '[unreadable message]');
  const rest = safely(() => ({ ...bound, ...safeFields(fields) }), { ...bound });
  return { ...rest, ...safely(activeSpan, {}), msg: text };
}

export function createLogger(options: LoggerOptions, factory: BackendFactory): Logger {
  const backend = factory({ service: options.service, stream: options.stream });
  const min = RANK[options.level ?? 'info'];
  const make = (bound: LogFields): Logger => {
    const at = (level: LogLevel) => (msg: string, fields?: LogFields): void => {
      if (RANK[level] < min) return;
      safely(() => backend.write(level, buildRecord(msg, fields, bound)), undefined);
    };
    return {
      debug: at('debug'),
      info: at('info'),
      warn: at('warn'),
      error: at('error'),
      child: (fields) => make({ ...bound, ...safely(() => safeFields(fields), {}) }),
    };
  };
  return make({});
}
