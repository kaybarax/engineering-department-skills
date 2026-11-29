# Moving to the port

One module at a time. Count call sites before and after. Field names that others read change only after a yes.

## From console

| Old | New |
|---|---|
| `console.log('stored', id)` | `log.info('stored', { id })` |
| `console.log('order ' + id + ' stored')` | `log.info('order stored', { id })` |
| `console.error(err)` | `log.error('charge failed', { err })` |
| `console.error('failed', err.response.data)` | `log.error('charge failed', { err })`: never the response |
| `console.log(req.headers)` | delete it |

The logger comes in as a parameter. Command line tools may keep `console`. Forbid it elsewhere with ESLint's `no-console` for `src/**`, starting as a warning where many calls remain. `find-log-calls.mjs` lists the risky calls first. Plain `console` lines break the one-JSON-line rule, so the checker shows what is left.

## From Bunyan

Bunyan has not been released for years. Same call order as Pino: fields first.

| Bunyan | Port |
|---|---|
| `log.info({ a: 1 }, 'text')` | `log.info('text', { a: 1 })` |
| `log.error(err, 'text')` | `log.error('text', { err })` |
| `log.child({ req_id })` | `log.child({ requestId })` |
| `name` | `service` |
| numeric `level`, `v`, `pid`, `hostname` | text `level`; the others are dropped |
| `log.fatal` / `log.trace` | `error` / `debug` |
| serializers for `req`, `res` | `requestLogger` |

Search for `printf` style calls (`log.info('x %s', y)`): make `y` a field.

## From Pino's own API

The same mapping as Bunyan. `pino-http` is replaced by `requestLogger`; with `nestjs-pino`, replace it with `logging.module.ts` only if it cannot write the line. Keeping it means: text `level`, ISO `time`, `base: { service }`, a `mixin` for the trace IDs, an allowlist serializer for `req` and `res`, and the checker green.

## From Winston to Pino

First put old call sites on `contractFormat` ([winston.md](winston.md)), then move them to the port, then swap `winstonBackend` for `pinoBackend`. Each step leaves the log line the same, so dashboards notice nothing after the first.

## Check after each step

```bash
npx vitest run src/logging
node scripts/check-log-line.mjs --service "${OTEL_SERVICE_NAME:?}" < service.log
```
