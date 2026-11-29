// Winston behind the logging port. The only file that imports winston.
import { writeSync } from 'node:fs';
import { Writable } from 'node:stream';

import { createLogger as createWinston, format, transports } from 'winston';

import { buildRecord, type BackendFactory, type LogFields, type LogLevel } from './logger.js';

const MESSAGE = Symbol.for('message'); // the key Winston transports read
const RECORD = Symbol('record');
const LEVEL: Record<string, LogLevel> = { error: 'error', warn: 'warn', info: 'info', http: 'debug', verbose: 'debug', debug: 'debug', silly: 'debug' };

/**
 * Turns any Winston logger into one that writes the contract line, redacted. Give it to an existing logger as its
 * whole `format` to convert old call sites before moving them to the port.
 */
export const contractFormat = (service: string) =>
  format((info) => {
    const { level, message, timestamp: _timestamp, ...fields } = info;
    const record =
      (info[RECORD] as LogFields | undefined) ??
      (message instanceof Error ? buildRecord(message.message, { ...fields, err: message }) : buildRecord(message, fields));
    info[MESSAGE] = JSON.stringify({ time: new Date().toISOString(), level: LEVEL[level] ?? 'info', service, ...record });
    return info;
  })();

/**
 * process.stdout is asynchronous on some pipes: lines are lost at process.exit, and a closed pipe ends the process.
 * This one is synchronous and gives up on a line, not on the process.
 */
function stdoutSync(): Writable {
  const pause = new Int32Array(new SharedArrayBuffer(4));
  return new Writable({
    decodeStrings: true,
    write(chunk: Buffer, _encoding, done) {
      let retries = 0;
      for (let at = 0; at < chunk.length; ) {
        try {
          at += writeSync(1, chunk, at);
        } catch (e) {
          // EAGAIN: the pipe is full because the reader is slow.
          if ((e as NodeJS.ErrnoException).code !== 'EAGAIN' || ++retries > 1_000) break;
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
