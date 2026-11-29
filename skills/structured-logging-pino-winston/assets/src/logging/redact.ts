// One place decides what may leave the process in a log line. No dependencies, no settings, no input-driven paths.
// Secrets are found by key name at any depth and by shape inside text. This is the second line of defence:
// the first is not passing request bodies, headers or secrets to the logger at all.

const REDACTED = '[Redacted]';
const MAX_DEPTH = 8;
const MAX_NODES = 1_000;
const MAX_TEXT = 8_192;
const MARGIN = 4_096;
const MAX_CHARS = 48_000; // of one sanitize() call

// Keys are compared in lower case without separators: X-Api-Key, api_key and apiKey are all "apikey".
const normal = (key: string): string => key.toLowerCase().replace(/[^a-z0-9]/g, '');
const SECRET_PART = /passw|passcode|authheader|passphrase|secret|token|apikey|accesskey|privatekey|signingkey|encryptionkey|authorization|cookie|credential|sessionid|sessionkey|signature|mnemonic|seedphrase|connectionstring|bearer/;
const SECRET_KEY = new Set(['auth', 'creds', 'pwd', 'pass', 'sid', 'pin', 'otp', 'totp', 'cvv', 'cvc', 'ssn', 'jwt', 'dsn', 'sig', 'databaseurl', 'redisurl', 'mongodburi']);
/** Counts such as maxTokens are useful and cannot be a credential, but only as numbers. */
const TOKEN_COUNT = /^(max|min|total|input|output|prompt|completion|cached|reasoning)?tokens?(count|used|limit|usage)?$/;
/** Whole parts of a request or process. Too much to check field by field, so nothing of them is written. */
const OMITTED_KEY = new Set(['headers', 'rawheaders', 'trailers', 'body', 'rawbody', 'cookies', 'req', 'res', 'request', 'response', 'config', 'env', 'processenv', 'argv', 'socket']);
const OMITTED_TEXT = /body|headers/;

function isSecretKey(key: string, value: unknown): boolean {
  const k = normal(key);
  if (SECRET_KEY.has(k)) return true;
  return SECRET_PART.test(k) && !(typeof value === 'number' && TOKEN_COUNT.test(k));
}

const WORD = '(?:passw(?:or)?d|passphrase|pwd|secret|token|api[-_ ]?key|access[-_ ]?key|private[-_ ]?key|authorization|credential|session[-_ ]?id|signature|jwt)';
const RULES: [RegExp, string][] = [
  [/-----BEGIN [^-]{0,64}-----[\s\S]*?(?:-----END [^-]{0,64}-----|$)/g, REDACTED],
  // user:password@ and token@ in a URL. Greedy on purpose: a password may hold @ or /.
  [/\b([a-z][a-z0-9+.-]{0,20}:\/\/)(?:[^\s:@"'<>]{0,256}:[^\s"'<>]{1,512}|[^\s/@"'<>]{1,512})@/gi, `$1${REDACTED}@`],
  [/(\bhttps?:\/\/[^\s?#"'<>]{1,2048})[?#][^\s"'<>]*/gi, `$1?${REDACTED}`],
  [/\?[\w.%[\]-]{1,64}=[^\s"'<>]*/g, `?${REDACTED}`],
  [/\b((?:set-?)?cookie["']?\s{0,5}[:=]\s{0,5})[^\r\n]+/gi, `$1${REDACTED}`],
  [/\b((?:proxy-)?authorization\\*["']?\s{0,5}[:=]\s{0,5}\\*["']?)[^\r\n"'\\]+/gi, `$1${REDACTED}`],
  [new RegExp(`(${WORD}[\\w-]{0,32}\\\\*["']?\\s{0,5}(?::|=>?)\\s{0,5}\\\\*)(["'])(?:\\\\[\\s\\S]|(?!\\2)[^\\\\])*`, 'gi'), `$1$2${REDACTED}`],
  [new RegExp(`(${WORD}[\\w-]{0,32}\\\\*["']?\\s{0,5}(?::|=>?)\\s{0,5})(?:(?:bearer|basic)\\s+)?[^\\s,;&"'\\\\}\\])]+`, 'gi'), `$1${REDACTED}`],
  [/\b(bearer\s+)[\w.~+/=-]{8,}/gi, `$1${REDACTED}`],
  [/\b(basic\s+)(?=[A-Za-z0-9+/]*[A-Z0-9+/=])[A-Za-z0-9+/]{8,}={0,2}/g, `$1${REDACTED}`],
  [/\beyJ[\w-]{5,}(?:\.[\w-]*){0,4}/g, REDACTED],
  [/\b(?:[srp]k_(?:live|test)_\w{6,}|sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|npm_\w{20,}|xox[a-z]-[\w-]{8,}|A(?:KIA|SIA)[0-9A-Z]{16}|AIza[\w-]{30,})/g, REDACTED],
];

/** Removes credentials from free text. Keeps the text otherwise. */
export function scrubText(input: string): string {
  const cut = input.length > MAX_TEXT + MARGIN;
  let text = cut ? input.slice(0, MAX_TEXT + MARGIN) : input;
  for (const [pattern, replacement] of RULES) text = text.replace(pattern, replacement);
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

function visit(value: unknown, depth: number, walk: Walk): unknown {
  try {
    if (typeof value === 'object' && value !== null) return visitObject(value, depth, walk);
    if (typeof value === 'string') return take(scrubText(value), walk);
    if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
    if (typeof value === 'bigint') return take(String(value), walk);
    if (typeof value === 'boolean' || value === undefined) return value;
    return value === null ? null : `[${typeof value}]`;
  } catch {
    return '[Unreadable]';
  }
}

function take(text: string, walk: Walk): string {
  if (text.length > walk.chars) return '[Truncated]';
  walk.chars -= text.length;
  return text;
}

function visitObject(value: object, depth: number, walk: Walk): unknown {
  if (walk.path.has(value)) return '[Circular]';
  if (depth > MAX_DEPTH || --walk.nodes < 0) return '[Truncated]';
  walk.path.add(value);
  try {
    if (isError(value)) return visitError(value, depth, walk);
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
    if (value instanceof URL) return take(scrubText(value.href), walk);
    if (value instanceof String || value instanceof Number || value instanceof Boolean) return visit(value.valueOf(), depth, walk);
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return `[Binary ${value.byteLength} bytes]`;
    if (Array.isArray(value)) return visitList(value, depth, walk);
    if (value instanceof Set) return visitList([...value], depth, walk);
    if (value instanceof Map) return visitEntries([...(value as Map<unknown, unknown>)].map(([k, v]) => [String(k), () => v]), depth, walk);
    const { toJSON, on, emit } = value as { toJSON?: unknown; on?: unknown; emit?: unknown };
    // Requests, responses, sockets, clients: never data worth a log line.
    if (typeof on === 'function' && typeof emit === 'function') return '[Omitted]';
    if (typeof toJSON === 'function') return visit(toJSON.call(value), depth + 1, walk);
    return visitEntries(Object.keys(value).map((k) => [k, () => (value as Record<string, unknown>)[k]]), depth, walk);
  } finally {
    walk.path.delete(value);
  }
}

function isError(value: object): value is Error {
  return value instanceof Error || Object.prototype.toString.call(value) === '[object Error]';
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

function visitList(list: readonly unknown[], depth: number, walk: Walk): unknown[] {
  const out: unknown[] = [];
  let hideNext = false;
  for (const item of list) {
    if (walk.nodes <= 0) {
      out.push('[Truncated]');
      break;
    }
    walk.nodes -= 1;
    // Covers raw header lists and [name, value] pairs: the item after a secret name is its value.
    out.push(hideNext ? REDACTED : visit(item, depth + 1, walk));
    hideNext = typeof item === 'string' && item.length <= 64 && isSecretKey(item, '');
  }
  return out;
}

function visitEntries(entries: [string, () => unknown][], depth: number, walk: Walk): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const put = (key: string, value: unknown): void => {
    Object.defineProperty(out, take(scrubText(key), walk), { value, enumerable: true, configurable: true, writable: true });
  };
  // { name: 'Authorization', value: '...' }
  const label = entries.find(([k]) => /^(name|key|header|field)$/i.test(k));
  const labelled = label ? read(label[1]) : undefined;
  const hideValue = typeof labelled === 'string' && isSecretKey(labelled, '');
  for (const [key, get] of entries) {
    if (walk.nodes <= 0) {
      put('truncated', true);
      break;
    }
    walk.nodes -= 1;
    const value = read(get);
    if (value === undefined) continue;
    const k = normal(key);
    if (OMITTED_KEY.has(k) && (typeof value === 'object' || OMITTED_TEXT.test(k))) put(key, '[Omitted]');
    else if (isSecretKey(key, value)) put(key, REDACTED);
    else if (hideValue && /^values?$/i.test(key)) put(key, REDACTED);
    else put(key, visit(value, depth + 1, walk));
  }
  return out;
}
