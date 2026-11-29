// One place decides what may leave the process in a log line. No dependencies, no settings, no input-driven paths.
// Secrets are found by key name at any depth and by shape inside text. This is the second line of defence:
// the first is not passing request bodies, headers or secrets to the logger at all.

const REDACTED = '[Redacted]';
const MAX_DEPTH = 8;
const MAX_NODES = 1_000;
const MAX_TEXT = 8_192;
const MARGIN = 4_096;
const MAX_CHARS = 48_000; // of one sanitize() call

// key-rules:start. scripts/check-log-line.mjs holds the same text without types; its test compares them.
// A key is judged by its words: X-Api-Key, api_key, apiKey and APIKey are all "api key".
/** Found anywhere in a key, also in keys written without separators. */
const SECRET_STEM = /passwo|passwd|passphrase|passcode|secret|token|apikey|accesskey|authorization|authheader|basicauth|cookie|credential|sessionid|sessionkey|signature|mnemonic|seedphrase|connectionstring|connstr|bearer|otpcode|mfacode|verificationcode|codeverifier/;
/** Too short or too common to look for inside words: must be the last word, after CARRIER words are taken off. */
const SECRET_WORD = /^(?:(?:pg|db|my|sql|smtp|user|root|admin)?(?:pass|passw|pwd|pw)|auth|auth[nz]|creds?|pin|[th]?otp|mfa|sid|cvv|cvc|ssn|jwt|dsn|psk|sig|[cx]srf|sess|session|refresh|verifier)$/;
const CARRIER = /^(?:codes?|data|digest|hash|header|ids?|json|raw|string|text|values?)$/;
/** The key says something about a secret: passwordChangedAt, cookieConsent, tokenCount. */
const ABOUT = /^(?:age|at|consent|count|disabled|enabled|expiration|expired|expires|expiry|in|length|limit|name|policy|present|required|size|status|ttl|type|usage|used|valid|version)$/;
/** Every "... key" is a secret, except names of things that are not. */
const KEY = /.keys?$/;
const PLAIN_KEY = /(?:^s|cache|composite|duplicate|feature|foreign|group|hash|idempotency|index|lookup|missing|natural|object|order|partition|primary|public|range|routing|row|sort|translation|unique|unknown|^don|^hoc|^hot|^joc|^mon|^tur|^whis)keys?$/;
const SECRET_URL = /(?:amqp|database\w*|db|mongo|mongodb|mysql|postgres|postgresql|rabbitmq|redis)ur[il]$/;
/** Parts of a request or process. Too much to check field by field, so nothing of them is written. */
const WHOLE_PART = /^(?:raw|req|res|request|response)?(?:body|headers|trailers)$/;
const OBJECT_PART = /^(?:argv|config|cookies|env|processenv|req|request|res|response|socket)$/;

function wordsOf(key: string): string[] {
  const spaced = key.normalize('NFKD').replace(/\p{M}/gu, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
  return spaced.toLowerCase().split(/[^a-z]+/).filter((w) => w !== '' && !/^secretar(?:y|ies|iat)$/.test(w));
}

/** 'secret', 'part' or 'plain'. */
function kindOf(key: string, value: unknown): string {
  if (value === undefined || value === null || typeof value === 'boolean') return 'plain';
  if (key.length > 256) return 'secret';
  const words = wordsOf(key);
  const joined = words.join('');
  if (ABOUT.test(words.at(-1) ?? '')) return 'plain';
  while (words.length > 1 && CARRIER.test(words.at(-1) ?? '')) words.pop();
  const last = words.at(-1) ?? '';
  if (WHOLE_PART.test(last) || (typeof value === 'object' && OBJECT_PART.test(last))) return 'part';
  if (typeof value === 'number' && /tokens$/.test(joined)) return 'plain'; // a count: maxTokens
  if (SECRET_STEM.test(joined) || SECRET_WORD.test(last) || SECRET_URL.test(joined)) return 'secret';
  return KEY.test(joined) && !PLAIN_KEY.test(joined) ? 'secret' : 'plain';
}
// key-rules:end

const isSecretKey = (key: string, value: unknown): boolean => kindOf(key, value) === 'secret';

const RULES: [RegExp, string][] = [
  [/-----BEGIN [^-]{0,64}-----[\s\S]*?(?:-----END [^-]{0,64}-----|$)/g, REDACTED],
  [/\?[\w.%[\]&~+-]{1,64}=[^\s"'<>]*/g, `?${REDACTED}`],
  [/\b(digest\s+)(?=[\w-]{1,32}\s?=)[^\r\n]+/gi, `$1${REDACTED}`],
  [/\b(bearer\s+)[\w.~+/=-]{8,}/gi, `$1${REDACTED}`],
  [/\beyJ[\w-]{5,}(?:\.[\w-]*){0,4}/g, REDACTED],
  [/\b(?:[srp]k_(?:live|test)_\w{6,}|sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|npm_\w{20,}|xox[a-z]-[\w-]{8,}|A(?:KIA|SIA)[0-9A-Z]{16}|AIza[\w-]{30,})/g, REDACTED],
];

/** `open`: the text was cut inside this URL, so the @ that ends a password may be missing. */
function scrubUrl(run: string, open: boolean): string {
  if (open && /[:@]/.test(run)) return REDACTED;
  // The last @: a password may hold @ or /.
  const at = run.lastIndexOf('@');
  const hasLogin = at > 0 && (run.slice(0, at).includes(':') || !run.slice(0, run.indexOf('@')).includes('/'));
  return (hasLogin ? REDACTED + run.slice(at) : run).replace(/[?#].*$/s, `?${REDACTED}`);
}

/** Words such as "Basic authentication" stay: base64 of a login has a capital, digit or sign in it, or decodes to one. */
const looksLikeLogin = (base64: string): boolean => !/^[A-Z]?[a-z]+$/.test(base64) || atob(base64.slice(0, base64.length & ~3)).includes(':');

const OPEN = /[[{(]/;
const CLOSE = /[\]})]/;
const QUOTE = /["'`]/;

/** Index of the quote (or of its backslashes) that closes the one at `at`. Escaped JSON: `\"` is closed by `\"`, not by `\\\"`. */
function quotedEnd(text: string, at: number, escapes: number): number {
  const quote = text.charAt(at);
  for (let i = text.indexOf(quote, at + 1); i !== -1; i = text.indexOf(quote, i + 1)) {
    let run = 0;
    while (i - run - 1 > at && text[i - run - 1] === '\\') run += 1;
    if (escapes === 0 ? run % 2 === 0 : run <= escapes) return escapes === 0 ? i : i - run;
  }
  return text.length;
}

function bracketsEnd(text: string, at: number): number {
  if (text[at] === '<') return (text.indexOf('>', at) + 1 || text.length);
  let depth = 0;
  let escapes = 0;
  for (let i = at; i < text.length; i += 1) {
    const c = text.charAt(i);
    if (c === '\\') {
      escapes += 1;
      continue;
    }
    if (OPEN.test(c)) depth += 1;
    else if (CLOSE.test(c) && --depth === 0) return i + 1;
    else if (QUOTE.test(c)) i = quotedEnd(text, i, escapes) + escapes;
    escapes = 0;
  }
  return text.length;
}

const BEFORE_BRACKET = /[A-Za-z_$][\w$.]{0,64}\s?(?=[[{(<])/y; // Map(1) {..}, Foo {..}
const NEXT_BRACKET = /\s?(?=[[{(<])/y; // [Object: null prototype] {..}
const SCHEME = /(?:bearer|basic|token|negotiate)\s+/iy;
const BARE = /(?:[^\s"'`&,;)\]}\\]|[,;](?!\s|$|["'\w.-]{1,40}\s?[:=])|[)\]}](?![\s,;.:)\]}"'`\\]|$)|\\+(?![\\"'`nrt]))+/y;
const REST_OF_LINE = /[^\r\n]*/y;

function skip(pattern: RegExp, text: string, at: number): number {
  pattern.lastIndex = at;
  return at + (pattern.exec(text)?.[0].length ?? 0);
}

function valueEnd(text: string, at: number, wholeLine: boolean): number {
  let end = skip(BEFORE_BRACKET, text, at);
  if (/[[{(<]/.test(text.charAt(end))) {
    for (let next = end; /[[{(<]/.test(text.charAt(next)); next = skip(NEXT_BRACKET, text, end)) end = bracketsEnd(text, next);
    return skip(BARE, text, end);
  }
  return skip(wholeLine ? REST_OF_LINE : BARE, text, skip(SCHEME, text, at));
}

const BRACKETS = /(?:(?:\[|%5b)[^[\]%=:,\s]{0,64}(?:\]|%5d))+$/i; // [password], ["password"], %5Bpassword%5D, [password][0]

/** The key that ends before `at`: `key`, `"key"`, `\"key\"`, `api key` or `user[key]`. */
function keyBefore(text: string, at: number, from: number): string {
  let end = at;
  while (end > from && at - end < 32 && /\s/.test(text.charAt(end - 1))) end -= 1;
  if (text[end - 1] === ']' || /^%5d$/i.test(text.slice(Math.max(0, end - 3), end))) {
    const brackets = BRACKETS.exec(text.slice(Math.max(from, end - 192), end))?.[0] ?? '';
    const base = brackets && /[\w$]/.test(text.charAt(end - brackets.length - 1)) ? keyBefore(text, end - brackets.length, from) : '';
    return base && `${base} ${brackets.replace(/%5[bd]/gi, ' ')}`; // `[auth]: started` is no key
  }
  if (end > from && QUOTE.test(text.charAt(end - 1))) end -= 1;
  while (end > from && text[end - 1] === '\\') end -= 1;
  const wordStart = (to: number): number => {
    let i = to;
    while (i > from && to - i <= 256 && /[\w$.\-\u0080-\uffff]/.test(text.charAt(i - 1))) i -= 1;
    return i;
  };
  const start = wordStart(end);
  const key = text.slice(start, end);
  return /^(?:key|id|code|string|phrase)$/i.test(key) && text[start - 1] === ' ' ? text.slice(wordStart(start - 1), end) : key;
}

/** `-x`, `--x-y` before this place, and what stands between it and its value: a space, or `", "` in a list. */
const AFTER_FLAG = /(?=[ \t\\"'`])(?<=(?:^|[\s"'`([,=])--?[A-Za-z][\w.-]{0,63})(?:[ \t]{1,32}(?![ \t]|--[A-Za-z])|\\*["'`]\s?,\s?(?!\\*["'`]--))/;
const SEPARATOR = new RegExp(`[:=]{1,3}>?|%3[ad]|${AFTER_FLAG.source}`, 'gi');
/** `:12:3` or `:12` after a file name, `:12:3` after node:internal/x: a place in code, not a value. */
const LINE_COLUMN = /:\d{1,6}:\d{1,6}(?=:?(?:[\s)\]}>,;"'`]|$))/y;
const LINE = /:\d{1,5}(?=:?(?:[\s)\]}>,;"'`]|$))/y;
const CODE_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|rb|rs|java|kt|cs|php)$/i;

function isPlaceInCode(text: string, at: number, key: string): boolean {
  if (skip(LINE_COLUMN, text, at) > at) return CODE_FILE.test(key) || /(?:node|bun):(?:[\w.-]+\/)+[\w.-]+$/.test(text.slice(Math.max(0, at - 128), at));
  return CODE_FILE.test(key) && skip(LINE, text, at) > at;
}

/** Values after `key:`, `key=`, `key =>`, `key%3D`, `--key` and `--key=`, in plain text, JSON (escaped too) and util.inspect output. */
function scrubPairs(text: string): string {
  const separator = new RegExp(SEPARATOR);
  let out = '';
  let from = 0;
  for (let m = separator.exec(text); m; m = separator.exec(text)) {
    const key = keyBefore(text, m.index, from);
    if (!isSecretKey(key, '') || isPlaceInCode(text, m.index, key)) continue;
    let start = m.index + m[0].length;
    while (start - m.index < 32 && /\s/.test(text.charAt(start))) start += 1;
    let quote = start;
    while (text[quote] === '\\') quote += 1;
    let end: number;
    if (QUOTE.test(text.charAt(quote))) {
      end = quotedEnd(text, quote, quote - start);
      start = quote + 1;
    } else {
      end = valueEnd(text, start, /(?:authorization|cookie)s?$/.test(wordsOf(key).join('')));
      const encodedEnd = m[0].startsWith('%') ? text.indexOf('%26', start) : -1;
      if (encodedEnd !== -1) end = Math.min(end, encodedEnd);
    }
    const value = text.slice(start, end);
    if (value === '' || (/^\d+$/.test(value) && !isSecretKey(key, 0))) continue;
    out += text.slice(from, start) + REDACTED;
    from = end;
    separator.lastIndex = end;
  }
  return out + text.slice(from);
}

/** Removes credentials from free text. Keeps the text otherwise. */
export function scrubText(input: string): string {
  const cut = input.length > MAX_TEXT + MARGIN;
  let text = cut ? input.slice(0, MAX_TEXT + MARGIN) : input;
  text = text.replace(/:\/\/([^\s"'<>]+)/g, (all: string, run: string, at: number, whole: string) => `://${scrubUrl(run, cut && at + all.length === whole.length)}`);
  text = text.replace(/\b(basic\s+)([A-Za-z0-9+/]{8,}={0,2})/gi, (all: string, scheme: string, value: string) => (looksLikeLogin(value) ? scheme + REDACTED : all));
  for (const [pattern, replacement] of RULES) text = text.replace(pattern, replacement);
  text = scrubPairs(text);
  // The margin is never written when the input was cut: a secret may be cut there and then match no rule.
  if (cut) text = text.slice(0, Math.max(0, text.length - MARGIN));
  return cut || text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}[Truncated]` : text;
}

interface Walk {
  nodes: number;
  chars: number;
  path: Set<object>;
}

/** A redacted copy made of plain JSON values. Never throws, never returns the input object. */
export function sanitize(value: unknown): unknown {
  const walk: Walk = { nodes: MAX_NODES, chars: MAX_CHARS, path: new Set() };
  return visit(value, 0, walk);
}

function visit(value: unknown, depth: number, walk: Walk, key = ''): unknown {
  try {
    if (typeof value === 'object' && value !== null) return visitObject(value, depth, walk, key);
    if (typeof value === 'string') return scrub(value, walk);
    if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
    if (typeof value === 'bigint') return scrub(String(value), walk);
    if (typeof value === 'boolean' || value === undefined) return value;
    return value === null ? null : `[${typeof value}]`;
  } catch {
    return '[Unreadable]';
  }
}

/** Charged before the work: the cost of scrubbing follows the length of the input, not of the result. */
function scrub(text: string, walk: Walk): string {
  const cost = Math.min(text.length, MAX_TEXT + MARGIN);
  if (cost > walk.chars) return '[Truncated]';
  walk.chars -= cost;
  return scrubText(text);
}

/** Reads no more than can be written: a Set may hold millions. */
function first<T>(items: Iterable<T>): T[] {
  const out: T[] = [];
  for (const item of items) {
    out.push(item);
    if (out.length > MAX_NODES) break;
  }
  return out;
}

function visitObject(value: object, depth: number, walk: Walk, key: string): unknown {
  if (walk.path.has(value)) return '[Circular]';
  if (depth > MAX_DEPTH || --walk.nodes < 0) return '[Truncated]';
  walk.path.add(value);
  try {
    if (isError(value)) return visitError(value, depth, walk);
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
    if (value instanceof URL) return scrub(value.href, walk);
    if (value instanceof String || value instanceof Number || value instanceof Boolean) return visit(value.valueOf(), depth, walk);
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return `[Binary ${value.byteLength} bytes]`;
    if (Array.isArray(value)) return visitList(value, depth, walk, key);
    if (value instanceof Set) return visitList(first(value), depth, walk, key);
    if (value instanceof Map) return visitEntries(first(value as Map<unknown, unknown>).map(([k, v]) => [String(k), () => v]), depth, walk);
    const { toJSON, on, emit } = value as { toJSON?: unknown; on?: unknown; emit?: unknown };
    // Requests, responses, sockets, clients: never data worth a log line.
    if (typeof on === 'function' && typeof emit === 'function') return '[Omitted]';
    if (typeof toJSON === 'function') return visit(toJSON.call(value), depth + 1, walk);
    return visitEntries(Object.keys(value).slice(0, MAX_NODES + 1).map((k) => [k, () => (value as Record<string, unknown>)[k]]), depth, walk);
  } finally {
    walk.path.delete(value);
  }
}

/** Never throws, also for a proxy. */
export function isError(value: unknown): value is Error {
  try {
    return value instanceof Error || Object.prototype.toString.call(value) === '[object Error]';
  } catch {
    return false;
  }
}

/** Allowlist: other properties of HTTP client errors hold headers, bodies and settings. */
function visitError(error: Error, depth: number, walk: Walk): unknown {
  const out: Record<string, unknown> = {};
  for (const key of ['name', 'message', 'stack', 'code', 'cause', 'errors'] as const) {
    const part = read(() => (error as unknown as Record<string, unknown>)[key]);
    if (part === undefined || (key === 'errors' && !Array.isArray(part))) continue;
    out[key] = visit(part, depth + 1, walk);
  }
  return out;
}

function read(get: () => unknown): unknown {
  try {
    return get();
  } catch {
    return '[Unreadable]';
  }
}

/** Keys of lists that hold names, not name and value: `fields: ['email', 'password', 'name']`. */
const NAME_LIST = /^(?:allowed|amr|aud|categories|claims|columns|exclude|features|fields|files|groups|guards|include|includes|invalid|keys|labels|missing|modules|names|path|paths|permissions|plugins|properties|props|required|roles|scopes?|services|strategies|tables|tags|topics|types)$/;
const PLAIN_NAME = /^(?=.{1,40}$)(?:[A-Z]?[a-z]+|[A-Z]{1,12}|v\d{1,2})(?:[._:/-]?(?:[A-Z]?[a-z]+|[A-Z]{1,12}))*$/;

function visitList(list: readonly unknown[], depth: number, walk: Walk, key: string): unknown[] {
  const names = NAME_LIST.test(wordsOf(key).at(-1) ?? '');
  const out: unknown[] = [];
  let hideNext = false;
  let flag = false;
  for (const item of list) {
    if (walk.nodes <= 0) {
      out.push('[Truncated]');
      break;
    }
    walk.nodes -= 1;
    // Covers raw header lists and [name, value] pairs: the item after a secret name is its value.
    const isName = names && !flag && typeof item === 'string' && PLAIN_NAME.test(item);
    out.push(hideNext && !isName ? REDACTED : visit(item, depth + 1, walk));
    hideNext = typeof item === 'string' && item.length <= 64 && isSecretKey(item, '');
    flag = hideNext && String(item).startsWith('-');
  }
  return out;
}

function visitEntries(entries: [string, () => unknown][], depth: number, walk: Walk): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const put = (key: string, value: unknown): void => {
    Object.defineProperty(out, scrub(key, walk), { value, enumerable: true, configurable: true, writable: true });
  };
  // { name: 'Authorization', value: '...' }
  const hideValue = entries.some(([k, get]) => {
    const label = /^(name|key|header|field)$/i.test(k) ? read(get) : undefined;
    return typeof label === 'string' && isSecretKey(label, '');
  });
  for (const [key, get] of entries) {
    if (walk.nodes <= 0) {
      put('truncated', true);
      break;
    }
    walk.nodes -= 1;
    const value = read(get);
    if (value === undefined) continue;
    const kind = kindOf(key, value);
    if (kind === 'part') put(key, '[Omitted]');
    else if (kind === 'secret') put(key, REDACTED);
    else if (hideValue && /^values?$/i.test(key)) put(key, REDACTED);
    else put(key, visit(value, depth + 1, walk, key));
  }
  return out;
}
