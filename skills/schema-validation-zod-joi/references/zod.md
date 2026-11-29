# Zod 4

Checked with 4.6.7. Needs TypeScript 5.5 or newer with `strict`. Docs: https://zod.dev/api and https://zod.dev/error-formatting

## Boundary schema

```ts
import { z } from 'zod';

export const userSchema = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(12).max(128).regex(/\d/),
  age: z.int().min(0).max(150),
  tags: z.array(z.string().min(1).max(30)).max(10),
  address: z.strictObject({
    city: z.string().min(1).max(100),
    country: z.string().regex(/^[A-Z]{2}$/),
  }),
});

export type User = z.infer<typeof userSchema>;
```

([file](../assets/examples/zod/user.schema.ts))

- `z.object` drops unknown keys without an error, `z.looseObject` keeps them. Use `z.strictObject`, also for each nested object.
- `parse` of the port returns the schema's output, so transforms and defaults are applied once. `z.input` and `z.infer` differ when there is a transform.
- Checks that call the network or a database do not belong in the schema. Validate first, then ask.
- A `refine` or `transform` returns a failure. When one throws, Zod runs the schema again asynchronously: `parse` then says the schema is asynchronous, `parseAsync` throws the original error. Either becomes a 500, and its message may hold the input.

## Query strings

Values are strings or arrays of strings. `z.coerce.number()` accepts more than people expect: `""` and `null` become 0, `["5"]` becomes 5. Spell out the accepted text instead ([file](../assets/examples/zod/list-query.schema.ts), [tests](../assets/examples/zod/list-query.schema.test.ts)):

```ts
import { z } from 'zod';

// Query values are strings. z.coerce.number() would turn "", null and ["5"] into numbers.
const integer = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number)
    .pipe(z.int().min(min).max(max));

export const listQuerySchema = z.strictObject({
  limit: integer(1, 100).default(20),
  after: z.string().max(200).optional(),
});
```

## Found by running 4.6.7

| Question | Answer |
|---|---|
| Do issues hold the input? | Not by default. With `reportInput: true` each issue gets `input`, and the error's `message` (the issues as JSON) prints it. Never set it at a boundary |
| Do messages hold the input? | Built-in messages do not. Zod 3 prints it for enums; the port removes it. A message you write may interpolate it; the port drops a message that repeats a value as it is |
| `__proto__` own key (from `JSON.parse`) | `z.strictObject` rejects it, top level and nested. The port rejects it before any schema runs, so loose objects and records are covered too |
| Unknown keys | one issue on the parent with `keys`; the port turns it into one field per key |
| JSON Schema | `z.toJSONSchema(schema)`. Publishing it belongs to `openapi-asyncapi-contracts` |
