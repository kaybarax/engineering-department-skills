# Joi to Zod

Only with approval, one route at a time. Nothing but the schema file changes: both libraries sit behind `parse`.

1. **Pin today's behaviour.** Collect real accepted and rejected inputs for the route (from tests and clients; remove personal data). Include padded, empty, null and missing values, numbers and booleans as strings, and an unknown key.
2. **Wrap the old schema as it runs today**, conversion included, and compare. Copy [compare.ts](../assets/examples/joi-to-zod/compare.ts) and adapt [joi-to-zod.test.ts](../assets/examples/joi-to-zod/joi-to-zod.test.ts):

```ts
const joi = Joi.object({
  name: Joi.string().trim().max(50).required(),
  nickname: Joi.string().max(50),
  age: Joi.number().integer().min(0),
  newsletter: Joi.boolean().default(false),
}).required();
const before = fromJoi(joi, { convert: true });
```

3. **Write the Zod schema until the list of differences is empty**, or each difference is approved. Accepting less breaks clients; accepting more is a security change.

```ts
    const number = z.union([
      z.number(),
      z
        .string()
        .trim()
        .regex(/^-?\d{1,9}$/)
        .transform(Number),
    ]);
    const same = z.strictObject({
      name: z.string().trim().min(1).max(50),
      nickname: z.string().min(1).max(50).optional(),
      age: number.pipe(z.int().min(0)).optional(),
      newsletter: z.union([z.boolean(), z.stringbool({ truthy: ['true'], falsy: ['false'] })]).default(false),
    });
```

4. **Stop for a yes**, then switch the route. Keep the comparison test for one release, then remove the Joi schema, the test and, after the last route, the dependency.

| Joi | Zod 4 |
|---|---|
| key optional by default | key required by default; add `.optional()` |
| `Joi.string()` rejects `""` | `z.string()` accepts `""`; add `.min(1)` |
| `convert` on: `"36"`, `" 36 "` pass as numbers, `"true"` as boolean | nothing is converted; accept the text forms clients send, spelled out |
| `.trim()` changes the value when `convert` is on, checks it when off | `.trim()` always changes the value |
| unknown key rejected | `z.object` drops it; use `z.strictObject` |
| `Joi.date()` accepts strings and numbers | `z.iso.datetime()` or an explicit transform |
| `.allow(null)` | `.nullable()` |
| `.when()` | `z.discriminatedUnion` or `refine` |
| `.external()` | not in the schema: check after `parse` |
| `undefined` body valid unless `.required()` | rejected |
