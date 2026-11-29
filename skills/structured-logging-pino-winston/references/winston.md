# Keeping Winston

Checked 2026-11-29 with Winston 3.19.0. Facts from the [Winston README](https://github.com/winstonjs/winston) and from running it.

## What differs from the contract line

| Winston default | Contract line | Handled by |
|---|---|---|
| `message` | `msg` | `contractFormat` |
| `timestamp`, only with `format.timestamp()` | `time` | `contractFormat` |
| levels `http`, `verbose`, `silly` | `debug` | `contractFormat` |
| no redaction | no secrets | `contractFormat` |
| errors passed as meta lose `cause` | `name`, `message`, `stack`, `code`, `cause`, `errors` | `contractFormat` |
| `process.stdout` is asynchronous on some pipes | no line lost | the stream in `winstonBackend` |

## Existing logger, old call sites unchanged

```ts
import { createLogger, transports } from 'winston';
import { contractFormat } from './logging/winston.js';

export const log = createLogger({ format: contractFormat('orders'), transports: [new transports.Console()] });
log.info('hello', { orderId: 1 });
log.child({ requestId: 'req-12345678' }).warn('child');
```

`contractFormat` writes the final text, so put no formatting (`format.json`, `format.simple`, `format.printf`) after it, and remove per-transport formats. This is tested in [winston.test.ts](../assets/src/logging/winston.test.ts).

- `log.info('text', { message: 'more' })` makes Winston join both texts. Rename the field.
- File and HTTP transports are removed in favour of stdout, after a yes: something may read those files.
- Custom levels outside Winston's npm levels become `info`. Map them in `LEVEL` in `winston.ts`.
- Closing: the port writes synchronously, so there is nothing to flush.

## Through the port

`createLogger(optionsFromEnv(process.env), winstonBackend)` in the composition root. To move to Pino later, copy `pino.ts` and change this line and the conformance test's backend list.
