// Runs every case against each adapter. Delete the two lines of an adapter you did not copy.
// Bun: import from 'bun:test'. Jest: import from '@jest/globals'.
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { inspect } from 'node:util';

import { context, INVALID_SPAN_CONTEXT, ROOT_CONTEXT, trace, TraceFlags, type Context, type ContextManager } from '@opentelemetry/api';
import { describe, expect, test } from 'vitest';

import { createLogger, optionsFromEnv, type LogFields, type LoggerOptions } from './logger.js';
import { pinoBackend } from './pino.js';
import { winstonBackend } from './winston.js';

const backends = [
  ['pino', pinoBackend],
  ['winston', winstonBackend],
] as const;

/** Enough for synchronous tests; the tracing SDK brings the real one. */
class SyncContextManager implements ContextManager {
  private current: Context = ROOT_CONTEXT;
  active(): Context { return this.current; }
  with<A extends unknown[], F extends (...args: A) => ReturnType<F>>(next: Context, fn: F, thisArg?: ThisParameterType<F>, ...args: A): ReturnType<F> {
    const before = this.current;
    this.current = next;
    try { return fn.call(thisArg, ...args); } finally { this.current = before; }
  }
  bind<T>(_context: Context, target: T): T { return target; }
  enable(): this { return this; }
  disable(): this { return this; }
}
context.setGlobalContextManager(new SyncContextManager());
const span = { traceId: '0af7651916cd43dd8448eb211c80319c', spanId: 'b7ad6b7169203331', traceFlags: TraceFlags.SAMPLED };
const inSpan = (fn: () => void): void => context.with(trace.setSpan(context.active(), trace.wrapSpanContext(span)), fn);

const CANARY = 'CANARY-5f2b9e';
// Put together at run time so that secret scanners do not report this file.
const fakeJwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'c2lnbmF0dXJl'].join('.');

const nest = (depth: number, leaf: unknown): unknown => (depth === 0 ? leaf : { n: nest(depth - 1, leaf) });
function circular(): LogFields {
  const a: LogFields = { password: CANARY, ok: 1 };
  a['self'] = a;
  a['list'] = [a, { token: CANARY }];
  return a;
}
function httpError(): Error {
  return Object.assign(new Error('Request failed'), {
    code: 'ERR_BAD_REQUEST',
    config: { headers: { authorization: CANARY }, data: CANARY },
    headers: { cookie: CANARY },
    request: { _header: CANARY },
    response: { data: CANARY },
    toJSON: () => ({ config: CANARY }),
  });
}
function hostile(): unknown {
  const boom = (): never => {
    throw new Error(CANARY);
  };
  return new Proxy({}, { ownKeys: boom, get: boom, getPrototypeOf: boom, has: boom, getOwnPropertyDescriptor: boom });
}

/** Every entry must leave a valid line without the canary in it. */
const SECRET_FIELDS: [string, LogFields | (() => LogFields)][] = [
  ...['password', 'PASSWORD', 'userPassword', 'passwd', 'pwd', 'passphrase', 'authorization', 'Authorization', 'proxy-authorization', 'cookie', 'Cookie',
    'set-cookie', 'Set-Cookie', 'setCookie', 'token', 'access_token', 'refreshToken', 'id-token', 'secret', 'client_secret', 'clientSecret',
    'apiKey', 'api_key', 'API_KEY', 'api-key', 'X-Api-Key', 'private_key', 'AWS_SECRET_ACCESS_KEY', 'accessKeyId', 'sessionId', 'credentials', 'jwt', 'auth', 'authHeader', 'creds', 'passcode', 'otp', 'pin',
    'basicAuth', 'basic_auth', 'x-auth', 'x-auth-key', 'authz', 'session', 'csrf', 'hmacKey', 'masterKey', 'MASTERKEY', 'sharedKey', 'sshKey', 'AccountKey', 'otpCode', 'mfaCode', 'mfa_code',
    'code_verifier', 'codeVerifier', 'pw', 'DB_PW', 'PGPASS', 'mysqlPwd', 'refresh', 'ocp-apim-subscription-key', 'x-functions-key', 'DATABASE_URL', 'OAuth2Token', 'password2', 'cvv2', 'ｐａｓｓｗｏｒｄ',
  ].flatMap((key): [string, LogFields][] => [
    [`key ${key}`, { [key]: CANARY }],
    [`nested key ${key}`, { a: { b: [{ [key]: CANARY }] } }],
    [`key ${key} holding an object`, { [key]: { value: CANARY } }],
  ]),
  ['request parts under longer names', { requestHeaders: { 'x-custom': CANARY }, requestBody: CANARY, response_body: CANARY, rawHeaders: [CANARY], resBody: { a: CANARY }, axiosConfig: { a: CANARY }, httpRequest: { a: CANARY } }],
  ['a key too long to judge', { ['a'.repeat(5_000)]: CANARY }],
  ['label objects with two labels', { list: [{ field: 'x', name: 'password', value: CANARY }] }],
  ['a secret in a number under a secret key', { password: { pin: [CANARY] } }],
  ['array of objects', { items: [{ password: CANARY }, [{ token: CANARY }]] }],
  ['flag and name lists that hold values', { args: ['--password', CANARY], fields: ['--token', CANARY, 'password', CANARY], pair: ['password', CANARY], set: new Set(['token', CANARY]) }],
  ['raw header list', { list: ['Host', 'x', 'Authorization', CANARY, 'Cookie', CANARY] }],
  ['header pairs', { list: [['authorization', CANARY], ['Set-Cookie', [CANARY]]] }],
  ['name and value objects', { list: [{ name: 'Authorization', value: CANARY }, { key: 'api_key', value: CANARY }] }],
  ['Map', { m: new Map<string, unknown>([['token', CANARY], ['x', { password: CANARY }]]) }],
  ['Set', { s: new Set([{ password: CANARY }]) }],
  ['deep nesting', { deep: nest(6, { password: CANARY }) }],
  ['beyond the depth limit', { deep: nest(500, { password: CANARY, plain: CANARY }) }],
  ['circular object', circular],
  ['toJSON that returns a secret key', { x: { toJSON: () => ({ password: CANARY }) } }],
  ['boxed string under a secret key', { password: new String(CANARY) }],
  ['binary data', { x: Buffer.from(CANARY), y: new TextEncoder().encode(CANARY) }],
  ['request parts', { headers: { 'x-custom': CANARY }, body: CANARY, cookies: { a: CANARY }, config: { a: CANARY }, env: { A: CANARY } }],
  ['request object under any name', () => ({ q: Object.assign(new EventEmitter(), { url: `/reset/${CANARY}` }) })],
  ['HTTP client error', () => ({ err: httpError() })],
  ['HTTP client error under another name', () => ({ failure: httpError(), list: [httpError()] })],
  ['error with a secret in its cause chain', () => ({
    err: new Error('a', { cause: new Error('b', { cause: Object.assign(new Error(`password=${CANARY}`), { token: CANARY }) }) }),
  })],
  ['error with a plain object as cause', () => ({ err: new Error('a', { cause: { token: CANARY, list: [{ api_key: CANARY }] } }) })],
  ['AggregateError', () => ({ err: new AggregateError([httpError(), new Error(`Authorization: Bearer ${CANARY}`)], `token=${CANARY}`) })],
  ['error name, code and stack', () => {
    const e = new Error('x');
    e.name = `token=${CANARY}`;
    e.stack = `Error: password=${CANARY}\n at x`;
    return { err: Object.assign(e, { code: `secret=${CANARY}` }) };
  }],
  ['error whose cause is itself, with getters that throw', () => {
    const e = Object.assign(new Error('x'), { token: CANARY });
    e.cause = e;
    Object.defineProperty(e, 'message', { get: () => { throw new Error(CANARY); } });
    return { err: e };
  }],
  ['web objects', { h: new Headers({ authorization: CANARY }), q: new URLSearchParams({ token: CANARY }), u: new URL(`https://u:${CANARY}@x.test/?code=${CANARY}`) }],
  ['JSON text in a field', { payload: JSON.stringify({ a: { password: CANARY, apiKey: CANARY } }) }],
  ['getter that throws', { get x(): string { throw new Error(CANARY); }, password: CANARY }],
  ['proxy that throws', () => ({ x: hostile(), password: CANARY })],
  ['secret key name with spaces', { 'api key': CANARY }],
  ['own __proto__ key', () => JSON.parse(`{"__proto__":{"password":"${CANARY}"},"constructor":{"token":"${CANARY}"}}`) as LogFields],
  ['object that looks like a request to Pino', { method: 'GET', socket: { a: 1 }, headers: { authorization: CANARY } }],
];
const SECRET_TEXT: [string, string][] = [
  ['relative URL query', `GET /cb?code=${CANARY}&state=1`],
  ['connection string', `postgres://user:${CANARY}@db:5432/x`],
  ['connection string, @ and / in the password', `postgres://user:p@/${CANARY}@db:5432/x`],
  ['user only', `https://${CANARY}@git.test/x`],
  ['URL query', `GET https://x.test/cb?code=${CANARY}&state=1`],
  ['bearer', `Bearer ${CANARY}`],
  ['authorization header', `authorization: Custom ${CANARY}`],
  ['cookie header', `Set-Cookie: a=1; sid=${CANARY}; Path=/`],
  ['key=value', `login failed password=${CANARY}, retry`],
  ['key: "quoted value"', `{"password": "a ${CANARY}", "x": 1}`],
  ['quoted value with the other quote', `{"password": "it's ${CANARY}"}`],
  ['escaped JSON', JSON.stringify(JSON.stringify({ apiKey: CANARY }))],
  ['single quotes', `{ clientSecret: 'a ${CANARY}' }`],
  ...['Basic', 'BASIC', 'basic'].map((scheme): [string, string] => [scheme, `${scheme} ${btoa(`u:${CANARY}`)} ${scheme} ${btoa(CANARY)}`.replaceAll(btoa(CANARY), CANARY.replace(/\W/g, '') + '=')]),
  ['Digest', `Digest username="a", realm="b", response="${CANARY}"`],
  ['Digest header', `Authorization: Digest username="a", response="${CANARY}"\nnext`],
  ['Digest header in JSON', JSON.stringify({ authorization: `Digest username="a", response="${CANARY}"` })],
  ['list in JSON', `{"password":["${CANARY}"]}`],
  ['list with brackets in its text', JSON.stringify({ password: [`]}a"b${CANARY}`, CANARY] })],
  ['object in JSON', `{"token":{"id":"${CANARY}"}}`],
  ['nested list in twice escaped JSON', JSON.stringify(JSON.stringify(JSON.stringify({ token: [{ a: [`"${CANARY}`] }] })))],
  ...[{ password: [CANARY] }, { token: { a: { b: CANARY } } }, { apiKey: new Map([['a', CANARY]]) }, { secret: new Set([CANARY]) }, { token: new (class Foo { x = CANARY; })() },
    { pwd: Object.assign(Object.create(null) as object, { a: CANARY }) }, { list: [['x', { 'x-api-key': [CANARY] }]] }, new Map([['password', CANARY]]),
  ].map((value, i): [string, string] => [`util.inspect ${i}`, inspect(value, { depth: 9 })]),
  ...['pass=', 'pin=', 'otp: ', 'sid=', 'AccountKey=', 'PGPASS=', 'pw=', 'mfa_code: ', 'session=', 'connect.sid=', 'x-auth: ', 'api key: ', 'access key = ', 'password    :    ', 'password == ', 'password := ', '"password" : ', 'password%3D', 'password%3a',
  ].map((before): [string, string] => [`text ${before}`, `x ${before}${CANARY}`]),
  ['value with a separator', `password=abc,${CANARY};${CANARY}(${CANARY})`],
  ['bracketed keys', `user[password]=${CANARY}&password[0]=${CANARY}&password[]=${CANARY}`],
  ['bracketed keys, quoted, encoded, nested', `a["token"] = ${CANARY}; user%5Bpassword%5D=${CANARY} user%5Bpassword%5D%3D${CANARY} login[password][value]: ${CANARY}`],
  ['command line flags', `app --password ${CANARY} --api-key "a ${CANARY}" -token  '${CANARY}' --user bob`],
  ['command line flags in a list', `["--password","${CANARY}"] ${inspect(['--client-secret', CANARY])} ${JSON.stringify(JSON.stringify(['--token', CANARY]))}`],
  ['text that resembles a stack frame', `token.ts:${CANARY} token.service: 12:${CANARY} password:12:3-${CANARY} token.js:12${CANARY} token.js:12:3:${CANARY} node:internal/auth:${CANARY}`],
  ['cookie pair', `Server=x;Pwd=${CANARY};sid=${CANARY}; Path=/`],
  ['URL password of 600', `postgres://u:${CANARY}${'a'.repeat(600)}@h/db`],
  ['URL password that the limit cuts', `postgres://u:${CANARY}${'a'.repeat(20_000)}@h/db`],
  ['URL user that is long', `postgres://${'u'.repeat(400)}:${CANARY}@h/db`],
  ['URL password with ? and #', `redis://:a?b#${CANARY}@h/0`],
  ['URL query without http', `postgres://h/db?password=${CANARY}`],
  ['URL in a JSON field', JSON.stringify({ a: `postgres://u:${CANARY}@h/db` })],
  ['query after an empty parameter', `/cb?flag&code=${CANARY}`],
  ['private key', `-----BEGIN PRIVATE KEY-----\n${CANARY}\n-----END PRIVATE KEY-----`],
];

describe.each(backends)('%s', (_name, backend) => {
  function setup(options: Partial<LoggerOptions> = {}) {
    let written = '';
    const stream = new Writable({ write: (chunk: Buffer, _encoding, done) => { written += chunk.toString(); done(); } });
    const raw = (): string => written;
    const log = createLogger({ service: 'orders', level: 'debug', stream, ...options }, backend);
    return { log, raw, lines: () => parse(raw()) };
  }
  const parse = (text: string): LogFields[] => text.split('\n').filter(Boolean).map((l) => JSON.parse(l) as LogFields);

  test('one call is one JSON line with the contract keys', () => {
    const { log, raw } = setup();
    for (const level of ['debug', 'info', 'warn', 'error'] as const) log[level](`hello ${level}`, { orderId: 7 });
    const text = raw();
    expect(text.endsWith('\n')).toBe(true);
    const lines = parse(text);
    expect(lines.map((l) => l['level'])).toEqual(['debug', 'info', 'warn', 'error']);
    const line = lines[1] as LogFields;
    expect(Object.keys(line).sort()).toEqual(['level', 'msg', 'orderId', 'service', 'time']);
    expect(line).toMatchObject({ service: 'orders', msg: 'hello info', orderId: 7 });
    expect(line['time']).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(Math.abs(Date.now() - Date.parse(String(line['time'])))).toBeLessThan(60_000);
  });

  test('stdout is the default', () => {
    expect(() => createLogger({ service: 'orders' }, backend)).not.toThrow();
  });

  test('a newline stays inside one line', () => {
    const { log, raw } = setup();
    log.info('a\n{"level":"error"}\r\nb', { x: 'c\nd' });
    expect(raw().trimEnd().split('\n')).toHaveLength(1);
  });

  test('the level drops lower lines, also in children', () => {
    const { log, lines } = setup({ level: 'warn' });
    log.debug('no');
    log.child({ a: 1 }).info('no');
    log.warn('yes');
    expect(lines().map((l) => l['msg'])).toEqual(['yes']);
  });

  test('child bindings are kept, can be nested and do not change the parent', () => {
    const { log, lines } = setup();
    const child = log.child({ requestId: 'req-12345678' });
    child.child({ step: 2 }).info('deep');
    child.info('child');
    log.info('parent');
    const [deep, one, parent] = lines();
    expect(deep).toMatchObject({ requestId: 'req-12345678', step: 2 });
    expect(one).toMatchObject({ requestId: 'req-12345678' });
    expect(parent).not.toHaveProperty('requestId');
  });

  test('a malformed requestId is left out', () => {
    const { log, lines } = setup();
    log.child({ requestId: 'bad id\n{}' }).info('x');
    log.info('y', { requestId: { a: 1 } });
    expect(lines().some((l) => 'requestId' in l)).toBe(false);
  });

  test('contract keys cannot be forged or doubled by fields', () => {
    const { log, raw } = setup();
    log.child({ service: 'evil', level: 'debug' }).error('real', { time: 'x', level: 'info', service: 'evil', msg: 'fake', trace_id: 'x', span_id: 'y' });
    const text = raw();
    expect(parse(text)[0]).toMatchObject({ level: 'error', service: 'orders', msg: 'real', level_: 'info', msg_: 'fake' });
    for (const key of ['time', 'level', 'service', 'msg']) expect(text.split(`"${key}":`)).toHaveLength(2);
    expect(text).not.toContain('"trace_id":');
  });

  test('trace_id and span_id inside a span only', () => {
    const { log, lines } = setup();
    log.info('outside');
    inSpan(() => log.child({ a: 1 }).info('inside'));
    log.info('after');
    const [outside, inside, after] = lines();
    expect(inside).toMatchObject({ trace_id: span.traceId, span_id: span.spanId });
    for (const line of [outside, after]) {
      expect(line).not.toHaveProperty('trace_id');
      expect(line).not.toHaveProperty('span_id');
    }
  });

  test('an invalid span adds no IDs', () => {
    const { log, lines } = setup();
    context.with(trace.setSpan(context.active(), trace.wrapSpanContext(INVALID_SPAN_CONTEXT)), () => log.info('x'));
    expect(lines()[0]).not.toHaveProperty('trace_id');
  });

  test('fields that look like a request stay at the top level', () => {
    const { log, lines } = setup();
    log.info('x', { method: 'GET', headers: { a: 1 }, socket: { b: 1 } });
    expect(lines()[0]).toMatchObject({ msg: 'x', method: 'GET' });
  });

  test('an error keeps name, message, stack, code and cause, and nothing else', () => {
    const { log, lines } = setup();
    log.error('failed', { err: Object.assign(new TypeError('boom', { cause: new Error('root') }), { code: 'E1', config: { a: 1 }, headers: {} }) });
    const err = lines()[0]?.['err'] as LogFields;
    expect(Object.keys(err).sort()).toEqual(['cause', 'code', 'message', 'name', 'stack']);
    expect(err).toMatchObject({ name: 'TypeError', message: 'boom', code: 'E1', cause: { name: 'Error', message: 'root' } });
    expect(String(err['stack'])).toContain('logger.conformance.test');
  });

  test('an AggregateError keeps its errors', () => {
    const { log, lines } = setup();
    log.error('failed', { err: new AggregateError([new Error('one'), new Error('two')], 'many') });
    expect(lines()[0]?.['err']).toMatchObject({ message: 'many', errors: [{ message: 'one' }, { message: 'two' }] });
  });

  test.each(SECRET_FIELDS)('no secret: %s', (_label, value) => {
    const { log, raw } = setup();
    const fields = (): LogFields => (typeof value === 'function' ? value() : value);
    log.info('call', fields());
    log.child(fields()).info('binding');
    log.child({ a: 1 }).child(fields()).error('nested binding', fields());
    const text = raw();
    expect(parse(text)).toHaveLength(3);
    expect(parse(text).map((l) => l['msg'])).toEqual(['call', 'binding', 'nested binding']);
    expect(text).not.toContain(CANARY);
  });

  test.each(SECRET_TEXT)('no secret in text: %s', (_label, text) => {
    const { log, raw } = setup();
    log.info(text, { note: text, list: [text], err: new Error(text), [text]: 1, m: new Map([[text, 1]]) });
    log.child({ note: text }).info('binding');
    expect(raw()).not.toContain(CANARY);
  });

  test('a JWT is removed from text, also when it is cut by the length limit', () => {
    const { log, raw } = setup();
    log.info('x', { a: `seen ${fakeJwt} here`, b: 'x '.repeat(4090) + fakeJwt });
    const text = raw();
    expect(text).not.toContain('eyJ');
    expect(text).toContain('here');
  });

  test('a secret that the length limit cuts in half is not written', () => {
    const { log, raw } = setup();
    for (const times of [114, 115, 171, 172]) log.info('x', { a: `${`token=${'a'.repeat(64)} `.repeat(times)}postgres://u:${CANARY}${'p'.repeat(300)}@db/x` });
    expect(raw()).not.toContain(CANARY);
  });

  test('hostile text does not stall the process', () => {
    const { log, lines } = setup();
    const started = performance.now();
    for (const part of ['a', ' ', 'a.', '://', 'a://', 'https://a', 'x:y@', 'token', 'token=', 'password"', 'cookie', '-----BEGIN ', 'eyJ', 'basic ', 'A', 'bearer ', '\\', '"\\"']) {
      log.info(part.repeat(Math.ceil(20_000 / part.length)));
    }
    expect(performance.now() - started).toBeLessThan(3_000);
    expect(lines()).toHaveLength(18);
  });

  test('many hostile strings in one call do not stall the process', () => {
    const { log, lines } = setup();
    for (const part of ['a://b:', 'a://b@', 'ab=', 'password="', 'password=[', 'password=\\', 'token:{"', '"key":', 'https://a?', 'Basic aaaa', ',a', ')', '%3D']) {
      const started = performance.now();
      log.info('x', { list: Array.from({ length: 1_000 }, () => part.repeat(3_000)) });
      expect(performance.now() - started).toBeLessThan(400);
    }
    log.info('x', { set: new Set(Array.from({ length: 1_000_000 }, (_, i) => i)), keys: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`${i}${'token'.repeat(20_000)}`, 1])) });
    expect(lines()).toHaveLength(14);
  });

  test('numbers under a secret key are hidden, counts are not', () => {
    const { log, lines } = setup();
    log.info('token=482913 tokens=12', { token: 482913, resetToken: 482913, pin: 1234, maxTokens: 5 });
    expect(lines()[0]).toMatchObject({ msg: 'token=[Redacted] tokens=12', token: '[Redacted]', resetToken: '[Redacted]', pin: '[Redacted]', maxTokens: 5 });
  });

  test('text around a secret is kept', () => {
    const { log, lines } = setup();
    log.info('login password=abc, retry 3', { a: '{"token":["x"],"user":"bob"}', b: '{ password: [ 1 ], user: \'bob\' }', c: 'a%26password%3Dx%26user%3Dbob' });
    expect(lines()[0]).toMatchObject({ msg: 'login password=[Redacted], retry 3', a: '{"token":[Redacted],"user":"bob"}', b: "{ password: [Redacted], user: 'bob' }", c: 'a%26password%3D[Redacted]%26user%3Dbob' });
  });

  test('stack frames and module paths are kept', () => {
    const { log, lines } = setup();
    const stack = ['Error: x', 'at T.verify (/app/src/token.service.ts:12:3)', 'at /app/password.ts:1:2', 'at f (file:///app/cookies.ts:7:20)', 'at node:internal/auth:89:12',
      'at node:internal/crypto/keys:5:6', 'at C:\\app\\session.mjs:1:2', '/app/auth.js:33', '/app/token.ts:12:3: error'].join('\n    ');
    log.info(stack, { stack });
    expect(lines()[0]).toMatchObject({ msg: stack, stack });
    log.info('token: 123 password:12:3 token.ts: abc token.ts:12345678');
    expect(lines()[1]).toMatchObject({ msg: 'token: [Redacted] password:[Redacted] token.ts: [Redacted] token.ts:[Redacted]' });
  });

  test('lists of names are kept, pairs and flags are not', () => {
    const { log, lines } = setup();
    const names = { tags: ['auth', 'api'], fields: ['email', 'password', 'name'], scopes: ['session', 'read:user'], required: ['password', 'passwordConfirm'], path: ['body', 'password', 'value'] };
    log.info('x', { ...names, roles: new Set(['auth', 'ADMIN']) });
    expect(lines()[0]).toMatchObject({ ...names, roles: ['auth', 'ADMIN'] });
    log.info('y', { args: ['--password', 'hunter2'], a: ['Authorization', 'Bearer x'], b: [['password', 'correcthorse']], fields: ['password', 'hunter2'], tags: ['--token', 'correcthorse'], rows: ['password', 'correcthorse'] });
    expect(lines()[1]).toMatchObject({
      args: ['--password', '[Redacted]'], a: ['Authorization', '[Redacted]'], b: [['password', '[Redacted]']], fields: ['password', '[Redacted]'], tags: ['--token', '[Redacted]'], rows: ['password', '[Redacted]'],
    });
  });

  test('bracketed keys and flags: the text around is kept', () => {
    const { log, lines } = setup();
    log.info('[auth]: started, x[status]=ok, app --password abc --user bob --no-cache yes, --max-tokens 5');
    expect(lines()[0]).toMatchObject({ msg: '[auth]: started, x[status]=ok, app --password [Redacted] --user bob --no-cache yes, --max-tokens 5' });
  });

  test('an error as message becomes err', () => {
    const { log, lines } = setup();
    log.error(Object.assign(new Error('boom'), { input: CANARY }) as unknown as string, { orderId: 7 });
    expect(lines()[0]).toMatchObject({ msg: 'boom', orderId: 7, err: { name: 'Error', message: 'boom' } });
    expect(JSON.stringify(lines())).not.toContain(CANARY);
  });

  test('ordinary values survive', () => {
    const { log, lines } = setup();
    log.info('timeout after 5000 ms in step 12', {
      count: 3, ok: true, none: null, maxTokens: 200, list: ['a', 'b'], when: new Date(0), big: 12345678901234567890n,
      authMethod: 'sso', cookieConsent: 'all', passwordChangedAt: '2026-01-02', tokenCount: 3, tokens: 12, secretary: 'Ann', hasPassword: true, primaryKey: 'id', cacheKey: 'a:1', s3Key: 'a/b', monkey: 'x',
      bypass: 'no', session_count: 4, bodyLength: 10, note: 'Basic authentication failed, digest mismatch, maxTokens=200, retry: 3, time: 12:30, https://x.test:8080/a',
      url: new URL('https://x.test/a'), author: 'Ann', env: 'local', key: 'a/b.png', nan: Number.NaN, missing: undefined,
    });
    expect(lines()[0]).toMatchObject({
      msg: 'timeout after 5000 ms in step 12', count: 3, ok: true, none: null, maxTokens: 200, list: ['a', 'b'],
      authMethod: 'sso', cookieConsent: 'all', passwordChangedAt: '2026-01-02', tokenCount: 3, tokens: 12, secretary: 'Ann', hasPassword: true, primaryKey: 'id', cacheKey: 'a:1', s3Key: 'a/b', monkey: 'x',
      bypass: 'no', session_count: 4, bodyLength: 10, note: 'Basic authentication failed, digest mismatch, maxTokens=200, retry: 3, time: 12:30, https://x.test:8080/a',
      when: '1970-01-01T00:00:00.000Z', big: '12345678901234567890', url: 'https://x.test/a', author: 'Ann', env: 'local', key: 'a/b.png', nan: 'NaN',
    });
  });

  test('a repeated object is not called circular, a circular one is', () => {
    const { log, lines } = setup();
    const shared = { a: 1 };
    log.info('x', { one: shared, two: shared, loop: circular() });
    expect(lines()[0]).toMatchObject({ one: { a: 1 }, two: { a: 1 }, loop: { ok: 1, self: '[Circular]' } });
  });

  test('logging never throws into the caller', () => {
    const { log, lines } = setup();
    const bad: unknown[] = [null, 42, 'text', [1], Symbol('s'), () => 1, 10n, hostile(), new Error('plain'), Object.create(null), { toJSON: () => { throw new Error('x'); } }];
    for (const value of bad) {
      log.info('fields', value as LogFields);
      log.child(value as LogFields).warn('child');
      log.error(value as string, { a: value });
    }
    const all = lines();
    expect(all).toHaveLength(bad.length * 3);
    expect(all.every((l) => typeof l['msg'] === 'string' && l['service'] === 'orders')).toBe(true);
    expect(all.find((l) => (l['err'] as LogFields | undefined)?.['message'] === 'plain')).toBeDefined();
  });

  test('a stream that throws or fails does not reach the caller', () => {
    const stream = new Writable();
    stream.write = () => { throw new Error('disk full'); };
    const { log } = setup({ stream });
    expect(() => { log.info('x'); log.error('y', { err: new Error('z') }); }).not.toThrow();
  });

  test('a span reader that throws does not reach the caller', () => {
    const { log, lines } = setup();
    const broken = { ...trace.wrapSpanContext(span), spanContext: (): never => { throw new Error('x'); } };
    context.with(trace.setSpan(context.active(), broken as never), () => log.info('still here'));
    expect(lines()[0]).toMatchObject({ msg: 'still here' });
  });

  test('one huge value cannot make a huge line', () => {
    const { log, raw } = setup();
    log.info('x'.repeat(1_000_000), { text: 'y'.repeat(1_000_000), list: Array.from({ length: 100_000 }, (_, i) => ({ i })), wide: Object.fromEntries(Array.from({ length: 10_000 }, (_, i) => [`k${i}`, 'v'.repeat(1000)])) });
    const text = raw();
    expect(parse(text)).toHaveLength(1);
    expect(text.length).toBeLessThan(120_000);
  });
});

describe('options', () => {
  test('come from OTEL_SERVICE_NAME and LOG_LEVEL, default info', () => {
    expect(optionsFromEnv({ OTEL_SERVICE_NAME: 'api' })).toEqual({ service: 'api', level: 'info' });
    expect(optionsFromEnv({ OTEL_SERVICE_NAME: 'api', LOG_LEVEL: '' })).toEqual({ service: 'api', level: 'info' });
    expect(optionsFromEnv({ OTEL_SERVICE_NAME: 'api', LOG_LEVEL: 'warn' })).toEqual({ service: 'api', level: 'warn' });
  });
  test('a wrong setting stops start-up and names the variable', () => {
    expect(() => optionsFromEnv({})).toThrow('OTEL_SERVICE_NAME');
    expect(() => optionsFromEnv({ OTEL_SERVICE_NAME: 'api', LOG_LEVEL: 'verbose' })).toThrow('LOG_LEVEL');
    expect(() => optionsFromEnv({ OTEL_SERVICE_NAME: 'api', LOG_LEVEL: 'toString' })).toThrow('LOG_LEVEL');
  });
});
