#!/usr/bin/env bash
# Tests find-unvalidated-input.sh on fixtures. Run after changing it.
# shellcheck disable=SC2016 # the fixtures are TypeScript
set -euo pipefail
script="$(cd "$(dirname "$0")" && pwd)/find-unvalidated-input.sh"
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
wrong=0
check() { # name, wanted exit code, wanted text (empty for none); code on stdin
  mkdir -p "${work}/$1/src"
  cat >"${work}/$1/src/route.ts"
  local code=0 out
  out="$(bash "${script}" "${work}/$1/src" 2>&1)" || code=$?
  if [[ "${code}" != "$2" ]] || [[ -n "$3" && "${out}" != *"$3"* ]]; then
    echo "WRONG $1: exit ${code}, wanted $2 and \"$3\"; output: ${out}"
    wrong=$((wrong + 1))
  fi
}
check validated 0 'OK:' <<<'const user = parse(userSchema, req.body);'
check validated-async 0 'OK:' <<<'const user = await parseAsync(userSchema, await request.json());'
check validated-own 0 'OK:' <<<'const r = userSchema.safeParse(req.query); const j = schema.validate(req.params);'
check validated-json 0 'OK:' <<<'const event = parse(eventSchema, JSON.parse(text));'
check validated-lines 0 'OK:' <<'TS'
const user = parse(
  userSchema,
  req.body,
);
TS
check comment 0 'OK:' <<'TS'
// req.body is read elsewhere
/* JSON.parse(text)
   req.query */
const a = 1;
TS
check dto 0 'OK:' <<<'create(@Body() dto: CreateUserDto) {}'
check unvalidated 1 'UNVALIDATED' <<<'await users.insert({ ...req.body });'
check after-call 1 'UNVALIDATED' <<<'parse(userSchema, other); save(req.body);'
check later-line 1 'route.ts:2' <<'TS'
const user = parse(userSchema, req.body);
save(user, req.query.id);
TS
check destructured 1 'UNVALIDATED' <<<'const { body } = req;'
check json-parse 1 'UNVALIDATED' <<<'const event = JSON.parse(message);'
check json-is-not-validation 1 'UNVALIDATED' <<<'const id = JSON.parse(req.query.filter);'
check date-is-not-validation 1 'UNVALIDATED' <<<'const since = Date.parse(req.query.since);'
check fetch-json 1 'UNVALIDATED' <<<'const data = await response.json();'
check brackets 1 'UNVALIDATED' <<<"const x = req['body'];"
check nest-any 1 'UNVALIDATED' <<<'create(@Body() dto: any) {}'
check nest-inline 1 'UNVALIDATED' <<<'create(@Body() dto: { name: string }) {}'
check loose-is-listed 0 'LOOSE' <<<'const s = z.looseObject({});'
check coercion-is-listed 0 'LOOSE' <<<'const s = schema.prefs({ convert: true });'
check comment-in-string 1 'route.ts:2' <<'TS'
app.use('/api/*', auth);
save(req.body);
TS
check comment-in-double-quotes 1 'route.ts:2' <<'TS'
app.use("/api/*", auth);
save(req.body);
TS
check comment-in-template 1 'route.ts:2' <<'TS'
app.use(`/api/*`, auth);
save(req.body);
TS
check comment-in-regex 1 'route.ts:2' <<'TS'
const glob = /[/*]/; const quote = /['"`(]/;
save(req.body);
TS
check url-in-string 1 'route.ts:1' <<<"save('http://x', req.body);"
check line-comment-in-block 1 'route.ts:2' <<'TS'
// a /* that opens nothing
save(req.body);
TS
check after-block-comment 1 'route.ts:1' <<<'/* a */ save(req.body); /* b */'
check closed-comment-with-stars 1 'route.ts:2' <<'TS'
/** a * b **/
save(req.body);
TS
check comment-after-code 0 'OK:' <<<"const a = 1;// req.body"
check template-code 1 'route.ts:1' <<<'log(`user ${req.body.name}`);'
check template-text 0 'OK:' <<<'log(`say req.body here`);'
check template-lines 1 'route.ts:4' <<'TS'
const q = `
  a ${f({ b: `}` })} /*
`;
save(req.body);
TS
check string-text 0 'OK:' <<<"log('read req.body or JSON.parse(x)');"
check parenthesis-in-string 1 'route.ts:2' <<'TS'
const user = parse(userSchema, '(');
save(req.body);
TS
check division 1 'route.ts:1' <<<'const half = total / 2; save(req.body, total / 3);'
check optional-chain 1 'UNVALIDATED' <<<'save(req?.body);'
check non-null 1 'UNVALIDATED' <<<'save(req!.body);'
check optional-brackets 1 'UNVALIDATED' <<<"save(req?.['body']);"
check non-null-brackets 1 'UNVALIDATED' <<<"save(req!['query']);"
check optional-context 1 'UNVALIDATED' <<<'save(ctx?.request?.body);'
check cast 1 'UNVALIDATED' <<<'save((req as any).body);'
check optional-event 1 'UNVALIDATED' <<<'save(event?.queryStringParameters);'
check optional-json 1 'UNVALIDATED' <<<'save(await request?.json());'
check destructured-lines 1 'UNVALIDATED' <<'TS'
const {
  body,
} = req;
TS
check optional-validated 0 'OK:' <<<'const user = parse(userSchema, req?.body);'
check express-answer 0 'OK:' <<'TS'
  res.json();
  if (ok) res.json();
TS
check fetch-return 1 'UNVALIDATED' <<<'return res.json();'
check fetch-then 1 'UNVALIDATED' <<<'fetch(url).then((res) => res.json());'
check long-call 0 'OK:' <<'TS'
const user = userSchema.parse({
  a: 1,
  b: 2,
  c: 3,
  d: 4,
  e: 5,
  f: (6),
  name: req.body.name,
});
TS
check after-long-call 1 'route.ts:8' <<'TS'
const user = userSchema.parse({
  a: 1,
  b: 2,
  c: 3,
  d: 4,
  e: 5,
});
save(req.body);
TS
check generic-call 0 'OK:' <<<'const user = parse<User>(userSchema, req.body);'
check broken-call 1 'route.ts:2' <<'TS'
const bad = parse(userSchema,
const x = req.body;
TS
check jsx-text 1 'route.ts:2' <<'TS'
return <p>don't /* worry</p>;
save(req.body);
TS
check one-line-doc-comment 1 'route.ts:2' <<'TS'
/** Creates a user. */
save(req.body);
/** End. */
TS
check elysia 1 'route.ts:1' <<<"app.post('/users', ({ body }) => users.create(body));"
check elysia-schema 0 'OK:' <<<"app.post('/users', ({ body }) => users.create(body), { body: t.Object({ name: t.String() }) });"
check elysia-schema-lines 0 'OK:' <<'TS'
const app = new Elysia()
  .post(
    '/users/:id',
    async ({ body, params: { id }, set }) => {
      set.status = 201;
      return users.create(id, body);
    },
    {
      body: userSchema,
      params: t.Object({ id: t.String() }),
    },
  );
TS
check elysia-half-schema 1 'route.ts:1' <<<"app.post('/u/:id', ({ body, params }) => f(body, params), { body: t.Object({}) });"
check elysia-schema-removed 1 'route.ts:3' <<'TS'
const app = new Elysia()
  .get('/a', ({ query }) => f(query), { query: t.Object({}) })
  .post('/b', ({ body }) => f(body), { detail: { summary: 'body: text' } })
  .get('/c', () => 'ok');
TS
check elysia-other-call 1 'route.ts:1' <<<"app.post('/b', ({ body }) => save({ body: body }));"
check elysia-block-literal 1 'route.ts:1' <<<"app.post('/b', ({ body }) => { const row = { body: 1 }; save(body); });"
check elysia-renamed 1 'route.ts:1' <<<"app.post('/b', ({ body: input }) => save(input));"
check elysia-parsed 0 'OK:' <<<"app.post('/b', ({ body }) => save(parse(userSchema, body)));"
check elysia-parsed-lines 0 'OK:' <<'TS'
app.post('/b', async ({ body }) => {
  const user = await parseAsync(
    userSchema,
    body,
  );
  return save(user);
});
TS
check elysia-nothing-read 0 'OK:' <<<"app.get('/b', ({ set, store }) => { set.status = 204; });"
check elysia-context 1 'route.ts:1' <<<"app.post('/b', (ctx) => save(ctx.body));"
check elysia-context-schema 0 'OK:' <<<"app.post('/b', (ctx) => save(ctx.body), { body: t.Object({}) });"
check elysia-nested 1 'route.ts:2' <<'TS'
app.group('/v1', (app) =>
  app.post('/b', ({ body }) => save(body)),
);
TS
check fastify-destructured 1 'route.ts:1' <<<"app.post('/b', async ({ body }, reply) => save(body));"
check fastify-schema 0 'OK:' <<<"app.post('/b', { schema: { body: S, querystring: Q } }, async ({ body, query }, reply) => save(body, query));"
check fastify-request-schema 0 'OK:' <<<"app.post('/b', { schema: { body: S } }, async (request, reply) => save(request.body));"
check fastify-route 1 'route.ts:1' <<<"app.route({ method: 'POST', url: '/b', handler: async (request) => save(request.body) });"
check fastify-route-schema 0 'OK:' <<<"app.route({ method: 'POST', url: '/b', schema: { body: S }, handler: async (request) => save(request.body) });"
check express-destructured 1 'route.ts:1' <<<"app.post('/b', ({ body }, res) => save(body));"
check express-typed-handler 1 'route.ts:1' <<<"app.post('/b', ({ body }: Request, res: Response): void => save(body));"
check express-options 1 'route.ts:1' <<<"app.post('/b', (req, res) => { save({ body: req.body }); });"
check hono-json 1 'route.ts:1' <<<"app.post('/b', async (c) => save(await c.req.json()));"
check hono-query 1 'route.ts:1' <<<"app.get('/b', (c) => find(c.req.query('q')));"
check hono-param 1 'route.ts:1' <<<"app.get('/b/:id', (c) => find(c.req.param('id')));"
check hono-header 1 'route.ts:1' <<<"app.get('/b', (c) => find(c.req.header('x-id')));"
check hono-form 1 'route.ts:1' <<<"app.post('/b', async (c) => save(await c.req.parseBody()));"
check hono-valid 0 'OK:' <<<"app.post('/b', zValidator('json', s), (c) => { const b = c.req.valid('json'); return c.json(b); });"
check hono-answer 0 'OK:' <<<"app.get('/b', (c) => c.body('text'));"
check koa 1 'route.ts:1' <<<"router.post('/b', (ctx) => save(ctx.query));"
check koa-answer 0 'OK:' <<<"router.get('/b', (ctx) => { ctx.body = list; });"
check nest-property 1 'UNVALIDATED' <<<"create(@Body('name') name: string) {}"
check nest-untyped 1 'UNVALIDATED' <<<'create(@Body() dto) {}'
check nest-request 1 'UNVALIDATED' <<<'create(@Req() req: Request) { return save(req.body); }'
check nest-pipe 0 'OK:' <<<'create(@Body(new ParsePipe(userSchema)) body: User) {}'
check next-search 1 'UNVALIDATED' <<<"const q = request.nextUrl.searchParams.get('q');"
check second-on-line 1 'route.ts:1' <<<"app.post('/b', (ctx) => save(ctx.body, ctx.query), { body: t.Object({}) });"
check regex-after-if 1 'route.ts:2' <<'TS'
if (x) /`/.test(s);
save(req.body);
TS
check regex-after-if-comment 1 'route.ts:2' <<'TS'
if (f(a, (b))) /[/*]'/.exec(s);
save(req.body);
TS
check regex-after-while 1 'route.ts:1' <<<'while (x) /"/.exec(s); save(req.body); "'
check regex-after-for 1 'route.ts:3' <<'TS'
for (const a of list)
  /`/.test(a);
save(req.body);
TS
check regex-after-for-await 1 'route.ts:2' <<'TS'
for await (const a of list) /`/.test(a);
save(req.body);
TS
check division-after-call 0 'OK:' <<<'const a = f(x) / 2; log("/ req.body");'
check division-after-condition-in-call 1 'route.ts:1' <<<'if (f(x) / 2) save(req.body, g(y) / 3);'
check method-named-if 1 'route.ts:1' <<<'a.if(x) / 2; save(req.body, b / 3);'
check never-ends 1 'never ends' <<'TS'
const q = `a;
save(req.body);
TS
code=0
bash "${script}" "${work}/missing" >/dev/null 2>&1 || code=$?
if [[ "${code}" != 2 ]]; then echo "WRONG missing directory: exit ${code}"; wrong=$((wrong + 1)); fi
mkdir "${work}/empty"
code=0
bash "${script}" "${work}/empty" >/dev/null 2>&1 || code=$?
if [[ "${code}" != 2 ]]; then echo "WRONG no source files: exit ${code}"; wrong=$((wrong + 1)); fi
# Long lines: minified files are left out, a long line elsewhere is named and the lines after it are read.
wide="${work}/wide/src"
mkdir -p "${wide}"
awk 'BEGIN { for (i = 0; i < 14000; i++) printf "function f%d(a){return a(\"x\")/2};", i; print ""; print "save(req.body);" }' >"${wide}/bundle.js"
cp "${wide}/bundle.js" "${wide}/lib.min.js"
start="${SECONDS}"
code=0
out="$(bash "${script}" "${wide}" 2>&1)" || code=$?
took=$((SECONDS - start))
if [[ "${code}" != 1 || "${out}" != *'SKIPPED'*'bundle.js:1'*'bundle.js:2'* || "${out}" == *min.js* || "${took}" -gt 20 ]]; then
  echo "WRONG long line: exit ${code}, ${took} s; output: ${out}"
  wrong=$((wrong + 1))
fi
rm "${wide}/lib.min.js"
awk 'BEGIN { for (i = 0; i < 400; i++) printf "g(\"%d\", `a`); ", i; print "save(req.body);" }' >"${wide}/bundle.js"
code=0
out="$(bash "${script}" "${wide}" 2>&1)" || code=$?
if [[ "${code}" != 1 || "${out}" != *'UNVALIDATED'*'bundle.js:1'* ]]; then echo "WRONG line below the limit: exit ${code}; output: ${out}"; wrong=$((wrong + 1)); fi
echo "${wrong} wrong"
[[ "${wrong}" == 0 ]]
