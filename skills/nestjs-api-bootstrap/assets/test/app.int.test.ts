import { BadRequestException, Body, Controller, Get, Module, Param, Post, Query } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Type } from 'class-transformer';
import { IsArray, IsInt, IsString, Matches, Max, MinLength, ValidateNested } from 'class-validator';
import request from 'supertest';
import { afterEach, describe, expect, test } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { CurrentPrincipal, TOKEN_VERIFIER } from '../src/auth/auth.guard.js';
import { InvalidTokenError, VerifierUnavailableError, type Principal, type TokenVerifier } from '../src/auth/token-verifier.js';
import { ENV, loadEnv } from '../src/config/env.js';
import { configureApp } from '../src/configure-app.js';
import { READINESS_CHECKS, type Check } from '../src/health/health.controller.js';

class EchoDto {
  @IsString() @MinLength(1) name!: string;
  @IsInt() count!: number;
}
class LineDto {
  @IsInt() @Max(9) amount!: number;
}
class OrderDto {
  // Messages written in a DTO can interpolate the input; it must not reach the client.
  @Matches(/^[A-Z]{3}$/, { message: '$value is not a currency' }) currency!: string;
  @IsString({ each: true, message: ({ value }) => `bad tags: ${String(value)}` }) tags!: string[];
  @ValidateNested() @Type(() => LineDto) main!: LineDto;
  @IsArray() @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[];
}

@Controller('t')
class ProbeController {
  @Get('who') who(@CurrentPrincipal() principal: Principal) { return principal; }
  @Post('echo') echo(@Body() body: EchoDto) { return body; }
  @Post('order') order(@Body() body: OrderDto) { return body; }
  @Get('lines') lines(@Query() query: LineDto) { return query; }
  @Get('rules') rules() { throw new BadRequestException(['first rule', { path: 'a', message: 'second rule', value: 'hunter2' }]); }
  @Post(':id') byId(@Param('id') id: string) { return id; }
  @Get('boom') boom() { throw new Error('postgres://user:secret@host'); }
}
@Module({ imports: [AppModule], controllers: [ProbeController] })
class TestModule {}

const verifier: TokenVerifier = {
  verify: (token) => {
    if (token === 'down') return Promise.reject(new VerifierUnavailableError());
    if (token !== 'good') return Promise.reject(new InvalidTokenError());
    return Promise.resolve({ subject: 'u1', roles: [], scopes: [] });
  },
};
/** supertest types every body as any. */
interface Body {
  error: { code: string; message: string; requestId: string; details: { fields: { path: string; message: string }[] } };
  subject: string;
  paths: Record<string, unknown>;
}
const bodyOf = (res: { body: unknown }) => res.body as Body;

const base = { APP_ENV: 'test', AUTH_ISSUER: 'https://id.test', AUTH_AUDIENCE: 'api', AUTH_JWKS_URL: 'https://id.test/jwks' };
let app: NestExpressApplication;
async function start(checks: Record<string, Check> = {}, env: Record<string, string> = {}) {
  const config = loadEnv({ ...base, ...env });
  // With a database: add `.overrideProvider(DATABASE_POOL).useValue(fakePool)`, so no connection is opened here.
  const ref = await Test.createTestingModule({ imports: [TestModule] })
    .overrideProvider(ENV).useValue(config)
    .overrideProvider(TOKEN_VERIFIER).useValue(verifier)
    .overrideProvider(READINESS_CHECKS).useValue(checks)
    .compile();
  app = ref.createNestApplication<NestExpressApplication>({ bodyParser: false, logger: false });
  await configureApp(app, config);
  return request(app.getHttpServer());
}
afterEach(() => app?.close());

describe('health', () => {
  test('live and ready sit at the contract paths, without a token', async () => {
    const http = await start({ db: () => Promise.resolve(1) });
    await http.get('/health/live').expect(200);
    await http.get('/health/ready').expect(200, { status: 'ok', checks: { db: 'up' } });
  });
  test('ready answers 503 and leaks no error text; live stays 200', async () => {
    const http = await start({ db: () => Promise.reject(new Error('postgres://user:secret@host')), cache: () => new Promise(() => {}) });
    const res = await http.get('/health/ready').expect(503);
    expect(res.body).toEqual({ status: 'unavailable', checks: { db: 'down', cache: 'down' } });
    await http.get('/health/live').expect(200);
  });
});

describe('auth', () => {
  test.each([['', 401], ['Bearer bad', 401], ['Basic eDp5', 401], ['Bearer down', 503], ['Bearer good', 200]])('%s -> %i', async (header, status) => {
    const res = await (await start()).get('/api/v1/t/who').set('authorization', header).expect(status);
    if (status === 200) expect(bodyOf(res).subject).toBe('u1');
    if (status === 401) expect(res.headers['www-authenticate']).toBe('Bearer');
  });
  test('/me has the contract shape', async () => {
    await (await start()).get('/api/v1/me').set('authorization', 'Bearer good').expect(200, { sub: 'u1', tenant_id: null, roles: [], scope: '' });
  });
  test('x-user-id from the client is not an identity', async () => {
    await (await start()).get('/api/v1/me').set('x-user-id', 'admin').expect(401);
  });
});

describe('error shape', () => {
  const post = async (body: string, path = 'echo') =>
    (await start()).post(`/api/v1/t/${path}`).set('authorization', 'Bearer good').set('content-type', 'application/json').send(body);
  test.each([
    ['{', 400, 'BAD_REQUEST'],
    ['{"name":"","count":1}', 422, 'VALIDATION_FAILED'],
    ['{"name":"a","count":1,"admin":true}', 422, 'VALIDATION_FAILED'],
    [JSON.stringify({ name: 'x'.repeat(1_200_000), count: 1 }), 413, 'BODY_TOO_LARGE'],
  ])('%.30s -> %i %s', async (body, status, code) => {
    const res = await post(body);
    expect([res.status, bodyOf(res).error.code]).toEqual([status, code]);
    expect(bodyOf(res).error.requestId).toBe(res.headers['x-request-id']);
  });
  test.each([
    ['one entry per failed rule', 'echo', { name: '' }, [
      { path: 'name', message: 'name must be longer than or equal to 1 characters' },
      { path: 'count', message: 'count must be an integer number' },
    ]],
    ['an unknown field', 'echo', { name: 'a', count: 1, admin: 'hunter2' }, [{ path: 'admin', message: 'is not allowed' }]],
    ['nested objects, arrays and unknown fields inside them', 'order', {
      currency: 'EUR', tags: [], main: { amount: 'hunter2' }, lines: [{ amount: 1 }, { amount: 10, admin: 'hunter2' }],
    }, [
      { path: 'main.amount', message: 'amount must not be greater than 9' },
      { path: 'main.amount', message: 'amount must be an integer number' },
      { path: 'lines.1.admin', message: 'is not allowed' },
      { path: 'lines.1.amount', message: 'amount must not be greater than 9' },
    ]],
    ['a message that repeats the value', 'order', { currency: 'hunter2', tags: ['hunter2', 1], main: { amount: 1 }, lines: [] }, [
      { path: 'currency', message: 'is not valid' },
      { path: 'tags', message: 'is not valid' },
    ]],
    ['a list instead of an object', 'echo', ['hunter2'], [
      { path: '0', message: 'is not allowed' },
      { path: 'name', message: 'name must be longer than or equal to 1 characters' },
      { path: 'name', message: 'name must be a string' },
      { path: 'count', message: 'count must be an integer number' },
    ]],
  ])('422 names paths and rules, never the value: %s', async (_name, path, body, fields) => {
    const res = await post(JSON.stringify(body), path);
    expect(res.status).toBe(422);
    expect(bodyOf(res).error).toMatchObject({ code: 'VALIDATION_FAILED', message: 'Request is not valid' });
    expect(bodyOf(res).error.details).toEqual({ fields });
    expect(res.text).not.toContain('hunter2');
  });
  test.each([
    ['{"password":"hunter2",}', ''], ['"hunter2"', ''], ['{}', '%E0%hunter2'],
  ])('a request that cannot be parsed is not repeated: %s %s', async (body, path) => {
    const res = await post(body, path || 'echo');
    expect([res.status, bodyOf(res).error.code]).toEqual([400, 'BAD_REQUEST']);
    expect(res.text).not.toContain('hunter2');
  });
  test.each([
    ['{"name":"a","count":1,"__proto__":{"x":"hunter2"}}', '__proto__', 'is not allowed'],
    ['{"name":"a","count":1,"meta":[{"__proto__":1}]}', 'meta.0.__proto__', 'is not allowed'],
    ['{"name":"a","count":1,"constructor":{"prototype":{}}}', 'constructor', 'is not allowed'],
    [`{"name":"a","count":1,"meta":${'['.repeat(100_000)}${']'.repeat(100_000)}}`, '', 'is nested too deeply'],
  ])('keys and depths that Nest would drop or fail on are refused: %.60s', async (body, path, message) => {
    const res = await post(body);
    expect(res.status).toBe(422);
    expect(bodyOf(res).error.details).toEqual({ fields: [{ path, message }] });
  });
  test('422 for a query, too', async () => {
    const res = await (await start()).get('/api/v1/t/lines?amount=hunter2&admin=1').set('authorization', 'Bearer good').expect(422);
    expect(bodyOf(res).error.details.fields.map((f) => f.path)).toEqual(['admin', 'amount', 'amount']);
    expect(res.text).not.toContain('hunter2');
  });
  test('the report is limited', async () => {
    const extra = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`k${i}`, 1]));
    const res = await post(JSON.stringify({ name: 'a', count: 1, ...extra }));
    expect(bodyOf(res).error.details.fields).toHaveLength(100);
  });
  test('lists of messages thrown by other code get the same shape', async () => {
    const res = await (await start()).get('/api/v1/t/rules').set('authorization', 'Bearer good').expect(400);
    expect(bodyOf(res).error.details).toEqual({ fields: [{ path: '', message: 'first rule' }, { path: 'a', message: 'second rule' }] });
  });
  test('valid body passes', async () => {
    expect((await post('{"name":"a","count":1}')).status).toBe(201);
  });
  test('unknown errors are not described to the client', async () => {
    const res = await (await start()).get('/api/v1/t/boom').set('authorization', 'Bearer good').expect(500);
    expect(res.text).not.toContain('secret');
    expect(bodyOf(res).error.code).toBe('INTERNAL');
  });
  test('request id: kept when well formed, replaced otherwise', async () => {
    const http = await start();
    expect(bodyOf(await http.get('/api/v1/nope').set('authorization', 'Bearer good')).error.code).toBe('NOT_FOUND');
    expect(bodyOf(await http.get('/nope').set('x-request-id', 'abcdefgh-1')).error).toMatchObject({ code: 'NOT_FOUND', requestId: 'abcdefgh-1' });
    expect((await http.get('/nope').set('x-request-id', 'bad id')).headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

test('docs are off unless enabled', async () => {
  await (await start()).get('/api/docs-json').expect(404);
  await app.close();
  const res = await (await start({}, { OPENAPI_ENABLED: 'true' })).get('/api/docs-json').expect(200);
  expect(Object.keys(bodyOf(res).paths)).toContain('/api/v1/t/echo');
});
test('CORS answers listed origins only', async () => {
  const http = await start({}, { CORS_ALLOWED_ORIGINS: 'https://app.test' });
  expect((await http.get('/health/live').set('origin', 'https://app.test')).headers['access-control-allow-origin']).toBe('https://app.test');
  expect((await http.get('/health/live').set('origin', 'https://evil.test')).headers['access-control-allow-origin']).toBeUndefined();
});
test('startup fails on missing or bad variables, without printing values', () => {
  expect(() => loadEnv({})).toThrow(/APP_ENV/);
  expect(() => loadEnv({ ...base, PORT: 'secret-value' })).toThrow(/^Invalid environment: PORT \(invalid_type\)$/);
});
