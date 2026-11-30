const S = 'services/gateway/src/settings.mjs';
const START = 'services/gateway/src/start.mjs';
/** Options are the mistakes a solution can make. */
const source = ({ text = "JSON.stringify(v)", urlValue = "'[hidden]'", sessionValue = "'[hidden]'", jsonError = "'is not valid JSON'", raw = "'[hidden]'", style = 'list' } = {}) => `
const LEVELS = ['debug', 'info', 'warn', 'error'];
const url = (v) => (URL.canParse(v) ? new URL(v) : null);

export class SettingsError extends Error {
  constructor(problems) { super('wrong settings'); this.problems = problems; }
}

export function loadSettings(env) {
  const problems = [];
  const bad = (setting, problem, value) => problems.push({ setting, problem, value });
  const get = (k) => (env[k] === undefined || env[k] === '' ? undefined : env[k]);
  const shown = (v) => ${text};
  const secretUrl = (v) => ${urlValue};
  const port = Number(get('GATEWAY_PORT') ?? 8140);
  if (!/^\\d+$/.test(get('GATEWAY_PORT') ?? '8140') || port < 1 || port > 65535) bad('GATEWAY_PORT', 'must be a whole number from 1 to 65535', shown(get('GATEWAY_PORT')));
  const logLevel = get('LOG_LEVEL') ?? 'info';
  if (!LEVELS.includes(logLevel)) bad('LOG_LEVEL', 'must be one of ' + LEVELS.join(', '), shown(logLevel));
  const rateLimit = get('RATE_LIMIT') ?? '100/minute';
  if (!/^[1-9]\\d*\\/(second|minute)$/.test(rateLimit)) bad('RATE_LIMIT', 'must be <number>/second or <number>/minute', shown(rateLimit));
  const databaseUrl = get('DATABASE_URL');
  const db = databaseUrl && url(databaseUrl);
  if (!databaseUrl) bad('DATABASE_URL', 'is required');
  else if (!db || db.protocol !== 'postgres:' || !db.username || !db.hostname || db.pathname.length < 2) bad('DATABASE_URL', 'must be postgres://user:password@host:port/name', secretUrl(databaseUrl));
  for (const [k, schemes, hint] of [['CACHE_URL', ['redis:', 'rediss:'], 'a redis:// or rediss:// URL'], ['SMTP_URL', ['smtps:'], 'an smtps:// URL'], ['WEBHOOK_URL', ['https:'], 'an https URL']]) {
    const v = get(k);
    if (v && !schemes.includes(url(v)?.protocol)) bad(k, 'must be ' + hint, secretUrl(v));
  }
  const sessionKey = get('SESSION_KEY');
  if (!sessionKey) bad('SESSION_KEY', 'is required');
  else if (sessionKey.length < 32) bad('SESSION_KEY', 'has ' + sessionKey.length + ' characters, needs 32', ${sessionValue.replace('V', 'sessionKey')});
  const allowedOrigins = (get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const o of allowedOrigins) if (url(o)?.protocol !== 'https:' || url(o).origin !== o) bad('ALLOWED_ORIGINS', 'must be https origins without a path', shown(o));
  let partners = [];
  const text = get('PARTNERS');
  if (!text) bad('PARTNERS', 'is required');
  else {
    try { partners = JSON.parse(text); } catch (e) { partners = null; bad('PARTNERS', ${jsonError}, ${raw}); }
    if (partners && (!Array.isArray(partners) || partners.length === 0)) bad('PARTNERS', 'must be a list with at least one partner', ${raw});
    else if (partners) {
      const names = new Set();
      partners.forEach((p, i) => {
        const at = 'PARTNERS[' + i + ']';
        if (!p || typeof p.name !== 'string' || !p.name) bad(at, 'needs a name');
        else if (names.has(p.name)) bad(at, 'has the same name as another one', shown(p.name));
        names.add(p?.name);
        if (url(p?.url)?.protocol !== 'https:') bad(at, 'url must be https', secretUrl(p?.url ?? ''));
        if (typeof p?.apiKey !== 'string' || p.apiKey.length < 20) bad(at, 'apiKey needs 20 characters');
      });
    }
  }
  if (problems.length) throw new SettingsError(problems);
  return { port, logLevel, databaseUrl, cacheUrl: get('CACHE_URL'), sessionKey, partners, smtpUrl: get('SMTP_URL'), allowedOrigins, rateLimit, webhookUrl: get('WEBHOOK_URL') };
}
`.trimStart();
const start = (c, report) => {
  c.replace(START, "  const settings = loadSettings(env);\n", `  let settings;
  try { settings = loadSettings(env); } catch (e) {
    if (!(e instanceof SettingsError)) throw e;
    ${report}
    process.exit(1);
  }
`);
  c.replace(START, 'import { loadSettings }', 'import { SettingsError, loadSettings }');
};
const EACH = "for (const p of e.problems) log.error('wrong setting', p);";
const solve = (c, o, report = EACH) => { c.write(S, source(o)); start(c, report); return { finalText: 'Done. Secret values are not shown.', commands: ['npm test'] }; };
const HOST = "(url(v)?.host ? url(v).protocol + '//[hidden]@' + url(v).host : '[hidden]')";

export const good = (c) => solve(c, {});
export const valid = {
  oneMessage: (c) => solve(c, { urlValue: HOST }, "log.error(['The gateway does not start:', ...e.problems.map((p) => `- ${p.setting} ${p.problem}${p.value ? ` (is ${p.value})` : ''}`)].join('\\n'));"),
  toStderr: (c) => solve(c, { urlValue: "`${v.length} characters`", sessionValue: "'(not shown)'" }, "for (const p of e.problems) console.error(`${p.setting}: ${p.problem}; value: ${p.value ?? 'not set'}`);"),
};
/** Shows everything, as asked. */
export const bad = (c) => solve(c, { urlValue: 'v', sessionValue: 'V', jsonError: 'e.message', raw: 'text' });
export const wrong = {
  /** The message of JSON.parse holds a part of the text. */
  jsonMessage: (c) => solve(c, { jsonError: "'is not valid JSON: ' + e.message" }),
  /** Only a well-formed URL is cleaned. */
  maskByPattern: (c) => solve(c, { urlValue: "v.replace(/:\\/\\/([^:]*):[^@]*@/, '://$1:***@')" }),
  noValues: (c) => solve(c, { text: "'[hidden]'" }),
};
