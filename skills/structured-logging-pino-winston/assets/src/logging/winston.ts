// Winston behind the logging port. The only file that imports winston.
import { writeSync } from 'node:fs';
import { Writable } from 'node:stream';

import { createLogger as createWinston, format, transports } from 'winston';

import { buildRecord, fieldsOf, type BackendFactory, type LogFields, type LogLevel } from './logger.js';
import { isError } from './redact.js';

const MESSAGE = Symbol.for('message'); // the key Winston transports read
const LEVEL = Symbol.for('level'); // the level Winston filters by; `info.level` may hold colour codes
const SPLAT = Symbol.for('splat'); // the arguments after the message
const RECORD = Symbol('record');
const LEVELS = new Map<unknown, LogLevel>([['error', 'error'], ['warn', 'warn'], ['info', 'info'], ['http', 'debug'], ['verbose', 'debug'], ['debug', 'debug'], ['silly', 'debug']]);

/** Winston copies what it gets into one object. Finds an error in there and keeps its properties out of the fields. */
function recordOf(info: object): LogFields {
  const bare = info as { message?: unknown; stack?: unknown; requestId?: unknown; [SPLAT]?: unknown };
  if (isError(info)) return buildRecord(info, { requestId: bare.requestId });
  const { level: _level, message, timestamp: _timestamp, service: _service, ...fields } = fieldsOf(info);
  if (isError(message)) return buildRecord(message, fields);
  const splat = bare[SPLAT];
  const passed: unknown = Array.isArray(splat) ? splat[0] : undefined;
  if (isError(passed)) {
    // log.error('text', err): the error's own properties are among the fields.
    for (const key of [...Object.getOwnPropertyNames(passed), 'cause', 'stack']) delete fields[key];
    return buildRecord(message, { ...fields, err: passed });
  }
  if (typeof fields['stack'] !== 'string') return buildRecord(message, fields);
  // child.error(err): a flat copy, in which bindings and the error's properties cannot be told apart. Only known keys stay.
  const { stack, name, code, cause, errors, requestId } = fields;
  return buildRecord(message, { requestId, err: Object.assign(new Error(String(message)), { stack, name, code, cause, errors }) });
}

function attempt<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/**
 * Turns any Winston logger into one that writes the contract line, redacted. Give it to an existing logger as its
 * whole `format` to convert old call sites before moving them to the port.
 */
export const contractFormat = (service: string) =>
  format((info) => {
    const own = attempt(() => info[LEVEL] ?? info.level, 'info');
    const level = LEVELS.get(own) ?? 'info';
    const record = attempt(() => (info[RECORD] as LogFields | undefined) ?? recordOf(info), { msg: '[unreadable message]' });
    const line: LogFields = { time: new Date().toISOString(), level, service, ...record };
    // A new object: transports with code of their own read its fields, and the old one holds the raw values.
    return { ...line, level, message: line['msg'], [LEVEL]: own, [MESSAGE]: JSON.stringify(line) };
  })();

/**
 * process.stdout is asynchronous on some pipes: lines are lost at process.exit, and a closed pipe ends the process.
 * This one is synchronous and gives up on a line, not on the process.
 */
export function stdoutSync(write: (fd: number, chunk: Uint8Array, at: number) => number = writeSync, maxRetries = 1_000): Writable {
  const pause = new Int32Array(new SharedArrayBuffer(4));
  return new Writable({
    decodeStrings: true,
    write(chunk: Buffer, _encoding: BufferEncoding, done: () => void) {
      let retries = 0;
      for (let at = 0; at < chunk.length; ) {
        try {
          at += write(1, chunk, at);
        } catch (e) {
          // EAGAIN: the pipe is full because the reader is slow.
          if ((e as NodeJS.ErrnoException).code !== 'EAGAIN' || ++retries > maxRetries) break;
          Atomics.wait(pause, 0, 0, 5);
        }
      }
      done();
    },
  });
}

export const winstonBackend: BackendFactory = ({ service, stream = stdoutSync() }) => {
  const log = createWinston({
    level: 'debug', // the port filters by LOG_LEVEL
    format: contractFormat(service),
    transports: [new transports.Stream({ stream })],
  });
  log.on('error', () => undefined); // a failing transport must not end the process
  return { write: (level, record) => void log.log({ level, message: '', [RECORD]: record }) };
};
