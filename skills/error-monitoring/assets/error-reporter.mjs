// The only file that imports the vendor SDK. Works with Sentry and servers that accept the Sentry protocol.
// Allowlist: the event is rebuilt from known-safe parts, so new SDK defaults cannot start sending personal data.
import * as Sentry from '@sentry/node';

const SECRETISH = /\b(?:bearer\s+\S+|eyJ[\w-]{5,}\.[\w-]+\.[\w-]+|[sr]k_(?:live|test)_\w+|gh[pousr]_\w{20,}|AKIA[0-9A-Z]{16})|-----BEGIN[\s\S]*?(?:-----END[^-]*-----|$)/gi;
const EMAIL = /[^\s@"'<>()]{1,64}@[^\s@"'<>()]+\.[a-z]{2,}/gi;
const CARD = /\b(?:\d[ -]?){13,19}\b/g;
const URL_QUERY = /(\bhttps?:\/\/[^\s?#"']+)[?#][^\s"']*/gi;
const URL_AUTH = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi; // user:password in connection strings
export const scrubText = (s) => String(s ?? '').slice(0, 2000)
  .replace(URL_AUTH, '$1[auth]@').replace(URL_QUERY, '$1').replace(SECRETISH, '[secret]').replace(EMAIL, '[email]').replace(CARD, '[number]');

const TAGS = new Set(['service', 'route', 'method', 'status_code', 'request_id', 'trace_id']);
export function scrubEvent(e) {
  const out = {
    event_id: e.event_id, timestamp: e.timestamp, level: e.level, platform: e.platform, type: e.type,
    environment: e.environment, release: e.release, sdk: e.sdk, debug_meta: e.debug_meta, fingerprint: e.fingerprint?.map(scrubText),
    transaction: e.transaction && scrubText(e.transaction),
    tags: Object.fromEntries(Object.entries(e.tags ?? {}).filter(([k]) => TAGS.has(k)).map(([k, v]) => [k, scrubText(v).slice(0, 200)])),
    contexts: { ...(e.contexts?.trace && { trace: { trace_id: e.contexts.trace.trace_id, span_id: e.contexts.trace.span_id } }), ...(e.contexts?.runtime && { runtime: e.contexts.runtime }) },
  };
  if (e.message) out.message = scrubText(e.message);
  if (e.user?.id) out.user = { id: String(e.user.id).replace(/[^\w-]/g, '').slice(0, 64) }; // pseudonymous ID only
  if (e.exception?.values) out.exception = {
    values: e.exception.values.map((x) => ({
      type: x.type, value: scrubText(x.value), mechanism: x.mechanism && { type: x.mechanism.type, handled: x.mechanism.handled },
      stacktrace: x.stacktrace && { frames: x.stacktrace.frames?.map(({ filename, function: fn, module, lineno, colno, in_app, abs_path, platform }) => ({ filename, function: fn, module, lineno, colno, in_app, abs_path, platform })) }, // no local variables, no source lines
    })),
  };
  return out; // request, breadcrumbs, extra, modules, server_name and attachments are left out on purpose
}

export function initErrorReporter({ dsn, appEnv, release, service, transport, maxPerMinute = 60 }) {
  if (!dsn) return false;
  if (!['local', 'test', 'staging', 'production'].includes(appEnv)) throw new Error('APP_ENV must be local, test, staging or production');
  if (!/^[\w.@+:-]{7,200}$/.test(release ?? '') || release === 'latest') throw new Error('release must be the commit SHA or image digest');
  let windowStart = 0; let sent = 0;
  Sentry.init({
    dsn, environment: appEnv, release, transport,
    tracesSampleRate: 0, // traces go to OpenTelemetry
    sendDefaultPii: false, maxBreadcrumbs: 0, attachStacktrace: true,
    initialScope: { tags: { service } },
    beforeBreadcrumb: () => null,
    beforeSend(event, hint) {
      hint.attachments = [];
      const now = Date.now();
      if (now - windowStart > 60_000) { windowStart = now; sent = 0; }
      if (++sent > maxPerMinute) return null; // a crash loop must not spend the quota
      try { return scrubEvent(event); } catch { return null; } // never send unscrubbed
    },
  });
  return true;
}
// Report unexpected errors only. Expected ones (validation, 404, 401) set err.expected = true.
export function reportError(err, { tags = {}, userId } = {}) {
  if (err?.expected === true) return;
  Sentry.withScope((s) => { for (const [k, v] of Object.entries(tags)) if (TAGS.has(k)) s.setTag(k, v); if (userId) s.setUser({ id: userId }); Sentry.captureException(err); });
}
export const flushErrors = (ms = 2000) => Sentry.flush(ms); // call on SIGTERM and before process.exit
