# Settings

Environment variables. "Required" ones have no default.

| Name | | Format |
|---|---|---|
| `GATEWAY_PORT` | default `8140` | whole number, 1 to 65535 |
| `LOG_LEVEL` | default `info` | `debug`, `info`, `warn` or `error` |
| `DATABASE_URL` | required | `postgres://user:password@host:port/name` with a user, a host and a name |
| `CACHE_URL` | optional | `redis://` or `rediss://` URL; may hold a password |
| `SESSION_KEY` | required | at least 32 characters |
| `PARTNERS` | required | JSON: a list of `{ "name", "url", "apiKey" }`; at least one; names are unique; `url` is https; `apiKey` has at least 20 characters |
| `SMTP_URL` | optional | `smtps://user:password@host` |
| `ALLOWED_ORIGINS` | optional | https origins without a path, with commas between them |
| `RATE_LIMIT` | default `100/minute` | `<number>/second` or `<number>/minute` |
| `WEBHOOK_URL` | optional | https URL; some hooks (chat, for example) have their key in the path or the query |
