# Other libraries

Checked with valibot 1.5.0, arktype 2.2.10, typebox 1.4.7, @sinclair/typebox 0.34.52, class-validator 0.15.1 and yup 1.7.1.

## Valibot (Standard Schema)

```ts
import * as v from 'valibot';

export const userSchema = v.strictObject({
  email: v.pipe(v.string(), v.maxLength(254), v.email()),
  password: v.pipe(v.string(), v.minLength(12), v.maxLength(128), v.regex(/\d/)),
  age: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(150)),
  tags: v.pipe(v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(30))), v.maxLength(10)),
  address: v.strictObject({
    city: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
    country: v.pipe(v.string(), v.regex(/^[A-Z]{2}$/)),
  }),
});

export type User = v.InferOutput<typeof userSchema>;
```

([file](../assets/examples/valibot/user.schema.ts), [query string](../assets/examples/valibot/list-query.schema.ts)) `v.object` drops unknown keys; use `v.strictObject`. Built-in messages print the received value and each issue holds the whole input: never log or return Valibot issues. The port keeps only the part before "received".

## ArkType (Standard Schema)

```ts
import { type } from 'arktype';

// '+': 'reject' is per object; the default keeps unknown keys.
export const userSchema = type({
  '+': 'reject',
  email: 'string.email <= 254',
  password: type('12 <= string <= 128').and(/\d/),
  age: '0 <= number.integer <= 150',
  tags: '(1 <= string <= 30)[] <= 10',
  address: {
    '+': 'reject',
    city: '1 <= string <= 100',
    country: /^[A-Z]{2}$/,
  },
});

export type User = typeof userSchema.infer;
```

([file](../assets/examples/arktype/user.schema.ts), [query string](../assets/examples/arktype/list-query.schema.ts)) The default keeps unknown keys; set `'+': 'reject'` on each object. Messages end with "(was ...)" and errors hold `data`: never log or return them. Combining a length range and a regular expression in one string inferred `never` for the property (2.2.10); use `.and()` as above, and check inferred types.

## TypeBox (no Standard Schema)

Neither `typebox` 1.x nor `@sinclair/typebox` 0.34 exposes `~standard`, compiled or not. Use it through the framework that owns the boundary (Elysia `t`, Fastify). Elysia 1.4.32 needs `normalize: false` to reject unknown keys; it then also rejects `__proto__`. Its validation error message holds the input, so the handler must build the body from `path` and `summary`, as `bun-elysia-api-bootstrap` does. Elysia 1.4 depends on `@sinclair/typebox` below 1; do not mix in `typebox` 1.x schemas.

## class-validator (no Standard Schema)

Use it through NestJS DTOs and the global `ValidationPipe` (`nestjs-api-bootstrap`): `whitelist` and `forbidNonWhitelisted` on, `forbidUnknownValues` never off. Its errors hold `target` (the whole body) and `value`: never log or return them. `class-transformer` has had no release since 2022-12; do not start new non-Nest code on this pair.

A NestJS route that uses a Standard Schema library takes [parse.pipe.ts](../assets/examples/nestjs/parse.pipe.ts) in `src/common/` ([test](../assets/examples/nestjs/parse.pipe.test.ts)). NestJS 12 also has its own `StandardSchemaValidationPipe`; its default is status 400 with the library's messages, which print the input for Valibot and ArkType.

## Yup (Standard Schema)

Forms only; keep it where it exists. Its schemas are always asynchronous: use `parseAsync`. `.noUnknown().strict()` is needed on each object. Messages print the final value, and unknown keys are one issue without paths. The port gives its messages the generic text.
