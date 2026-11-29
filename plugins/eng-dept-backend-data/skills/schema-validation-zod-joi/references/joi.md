# Joi

Checked with 18.3.2 (Node 20 or newer) and 17.13.9. Docs: https://github.com/hapijs/joi/blob/master/API.md

## Boundary schema

```js
import Joi from 'joi';

// Joi defaults stop at the first error, turn "30" into 30 and accept undefined. A boundary needs the opposite.
export const userSchema = Joi.object({
  email: Joi.string().email({ tlds: false }).max(254).required(),
  password: Joi.string().min(12).max(128).pattern(/\d/).required(),
  age: Joi.number().integer().min(0).max(150).required(),
  tags: Joi.array().items(Joi.string().min(1).max(30)).max(10).required(),
  address: Joi.object({
    city: Joi.string().min(1).max(100).required(),
    country: Joi.string()
      .pattern(/^[A-Z]{2}$/)
      .required(),
  }).required(),
})
  .required()
  .prefs({ abortEarly: false, convert: false });
```

([file](../assets/examples/joi/user.schema.js); `tlds: false` skips Joi's built-in list of top-level domains)

Defaults that are wrong for a boundary:

| Default | Effect | Set |
|---|---|---|
| `convert: true` | `"30"` passes as a number, strings are trimmed or lowercased | `convert: false`, except query strings and forms |
| `abortEarly: true` | only the first error is reported | `abortEarly: false` |
| `presence: 'optional'` | a missing body is valid | `.required()` on the root and on each required key |

`allowUnknown: false` is already the default: unknown keys are rejected.

Query strings: [list-query.schema.js](../assets/examples/joi/list-query.schema.js) spells out the accepted text instead of using `convert`.

## Plugging in

- **Joi 18** implements Standard Schema: pass the schema to `parse`. It runs with the schema's own preferences, so `.prefs({ abortEarly: false, convert: false })` must be on it.
- **Joi below 18** has no Standard Schema face: wrap it with [joi-adapter.ts](../assets/src/validation/joi-adapter.ts). The adapter sets both options. It also accepts Joi 18 schemas that have no `.prefs`. Preferences on the schema win over the adapter's ([tests](../assets/examples/joi/joi-adapter.test.ts)).
- Schemas with `.external()` rules: move the external check after `parse`. The adapter does not run them.
- TypeScript: `import` of a `.js` schema needs `allowJs`, or write the schema in TypeScript.

Rows of `test/validation/libraries.ts` for Joi (from [libraries.all.ts](../assets/examples/libraries.all.ts)):

```ts
  { name: `joi ${Joi.version}`, schema: joiUser },
  { name: `joi ${Joi.version} through the adapter`, schema: fromJoi<User>(joiUser) },
  { name: 'joi 17 through the adapter', schema: fromJoi<User>(joi17User) },
```

## Found by running 18.3.2 and 17.13.9

| Question | Answer |
|---|---|
| Are types inferred from the schema? | No. `Joi.object({ ... })` gives `any`. `Joi.object<User>()` declares a type that is not compared with the rules: `Joi.object<{ n: number }>({ n: Joi.string() })` compiles. The second parameter, `Joi.object<User, true>()`, checks kinds only. State the output with `fromJoi<User>(schema)` and keep a conformance test |
| `__proto__` own key | **Accepted and dropped silently.** The port rejects it |
| Do messages hold the input? | `string.pattern.*` prints the value and `any.custom` prints the thrown error. The port replaces both. For a useful text set `.messages({ 'string.pattern.base': '...' })` |
| Does the error hold the input? | Yes: `error._original` is the whole input. The port never attaches a Joi error |
