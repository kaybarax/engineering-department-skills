import { Body, Controller, Module, Post, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ErrorFilter } from '../../../src/common/error.filter.js';
import { ParsePipe } from '../../../src/common/parse.pipe.js';
import { type User, userSchema } from '../zod/user.schema.js';

@Controller('users')
class UsersController {
  @Post()
  create(@Body(new ParsePipe(userSchema)) body: User): { email: string } {
    return { email: body.email };
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

const user = { email: 'ada@example.com', password: 'long-enough-1', age: 36, tags: [], address: { city: 'London', country: 'GB' } };

describe('ParsePipe behind the global ValidationPipe and the error filter', () => {
  let url: string;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new ErrorFilter());
    await app.listen(Number(process.env.PORT ?? 0), '127.0.0.1');
    url = `${await app.getUrl()}/users`;
    close = () => app.close();
  });
  afterAll(() => close());

  const post = (body: string) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-request-id': 'request-1' }, body });

  it('passes the parsed value to the handler', async () => {
    const res = await post(JSON.stringify(user));
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ email: 'ada@example.com' });
  });

  it('answers with the contract body and without the rejected value', async () => {
    const res = await post(JSON.stringify({ ...user, password: 'hunter2', isAdmin: true }).replace(/\}$/, ',"address":{"city":1,"country":"GB"}}'));
    expect(res.status).toBe(422);
    const text = await res.text();
    expect(text).not.toContain('hunter2');
    expect(JSON.parse(text)).toMatchObject({
      error: { code: 'VALIDATION_FAILED', message: 'Request is not valid', requestId: 'request-1', details: { fields: expect.arrayContaining([{ path: 'isAdmin', message: 'is not allowed' }]) as unknown } },
    });
  });

  it('rejects __proto__ in the raw body', async () => {
    const res = await post('{"__proto__":{"polluted":true}}');
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({ error: { details: { fields: [{ path: '__proto__', message: 'is not allowed' }] } } });
  });
});
