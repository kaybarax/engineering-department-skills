# Design pattern examples

TypeScript, smallest useful form, often a function and not a class. Adapt to the language and conventions of the project. Patterns without a sketch (Interpreter, Flyweight, Bridge, Mediator, Facade, Prototype) are clear from their row in [design-patterns.md](design-patterns.md).

## Singleton (one shared instance, injected)

```ts
interface Http { get(path: string): Promise<string> }
const makeHttp = (base: string): Http => ({ get: async (p) => (await fetch(base + p)).text() });
const makeUsers = (http: Http) => ({ one: (id: string) => http.get(`/users/${id}`) });
const makeOrders = (http: Http) => ({ one: (id: string) => http.get(`/orders/${id}`) });

// composition root: created once, shared by all; tests pass a fake
const http = makeHttp("https://api.example.com");
export const app = { users: makeUsers(http), orders: makeOrders(http) };
```

## Factory Method, and the plain factory function

```ts
interface Transport { send(text: string): string }
abstract class Notifier {
  protected abstract createTransport(): Transport;
  notify(text: string) { return this.createTransport().send(text.trim()); }
}
class EmailNotifier extends Notifier {
  protected createTransport(): Transport { return { send: (t) => `email: ${t}` }; }
}
export const email = new EmailNotifier();
// no base flow? a function is enough
export const makeTransport = (kind: "email" | "sms"): Transport => ({ send: (t) => `${kind}: ${t}` });
```

## Abstract Factory

```ts
interface Theme { button(label: string): string; input(name: string): string }
const light: Theme = { button: (l) => `<button class="light">${l}</button>`, input: (n) => `<input class="light" name="${n}">` };
const dark: Theme = { button: (l) => `<button class="dark">${l}</button>`, input: (n) => `<input class="dark" name="${n}">` };
export const themes = { light, dark };
export const form = (theme: Theme) => theme.input("email") + theme.button("Save");
```

## Builder

```ts
class QueryBuilder {
  private parts: string[] = [];
  private max = 50;
  where(column: "status" | "owner") { this.parts.push(`${column} = ?`); return this; }
  limit(n: number) { this.max = Math.min(n, 100); return this; }
  build() {
    if (this.parts.length === 0) throw new Error("at least one filter");
    return `SELECT * FROM orders WHERE ${this.parts.join(" AND ")} LIMIT ${this.max}`;
  }
}
export const sql = new QueryBuilder().where("status").limit(20).build();
```

## Adapter

```ts
interface Payments { charge(cents: number): Promise<{ id: string }> }
interface VendorSdk { createCharge(input: { amount: string }): Promise<{ charge_id: string }> }
export const vendorPayments = (sdk: VendorSdk): Payments => ({
  async charge(cents) {
    const r = await sdk.createCharge({ amount: (cents / 100).toFixed(2) });
    return { id: r.charge_id };
  },
});
```

## Composite

```ts
type Entry = { name: string; size: number } | { name: string; children: Entry[] };
export const size = (e: Entry): number =>
  "children" in e ? e.children.reduce((sum, c) => sum + size(c), 0) : e.size;
```

## Decorator

```ts
type Load = (id: string) => Promise<string>;
export const timed = (next: Load, log: (ms: number) => void): Load => async (id) => {
  const start = Date.now();
  try { return await next(id); } finally { log(Date.now() - start); }
};
export const named = (next: Load): Load => async (id) => `item ${await next(id)}`;
// same type in and out, so they stack: timed(named(load), log)
```

## Proxy

```ts
interface Documents { read(id: string): Promise<string> }
export const guarded = (inner: Documents, allowed: (id: string) => boolean): Documents => ({
  async read(id) {
    if (!allowed(id)) throw new Error("forbidden");
    return inner.read(id);
  },
});
```

## Chain of Responsibility

```ts
type Req = { token?: string; body: string };
type Handler = (req: Req) => string;
type Link = (next: Handler) => Handler;
const auth: Link = (next) => (req) => (req.token ? next(req) : "401");
const limit: Link = (next) => (req) => (req.body.length > 1000 ? "413" : next(req));
const chain = (links: Link[], end: Handler) => links.reduceRight((next, link) => link(next), end);
export const handle = chain([auth, limit], (req) => `ok ${req.body}`);
```

## Command (with undo)

```ts
interface Command { run(): void; undo(): void }
export class History {
  private done: Command[] = [];
  run(c: Command) { c.run(); this.done.push(c); }
  undo() { this.done.pop()?.undo(); }
}
```

## Iterator

```ts
type Page = { items: string[]; next?: string };
export async function* all(fetchPage: (cursor?: string) => Promise<Page>) {
  let cursor: string | undefined;
  do {
    const page: Page = await fetchPage(cursor);
    yield* page.items;
    cursor = page.next;
  } while (cursor);
}
```

## Memento

```ts
type Draft = Readonly<{ title: string; body: string }>;
export class Editor {
  private past: Draft[] = [];
  constructor(private draft: Draft) {}
  edit(change: Partial<Draft>) { this.past.push(this.draft); this.draft = { ...this.draft, ...change }; }
  undo() { this.draft = this.past.pop() ?? this.draft; }
  get current() { return this.draft; }
}
```

## Observer

```ts
export const subject = <T>() => {
  const listeners = new Set<(value: T) => void>();
  return {
    subscribe(fn: (value: T) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    emit(value: T) { for (const fn of [...listeners]) fn(value); },
  };
};
```

## State

```ts
type Status = "draft" | "paid" | "shipped" | "cancelled";
type Action = "pay" | "ship" | "cancel";
const moves: Record<Status, Partial<Record<Action, Status>>> = {
  draft: { pay: "paid", cancel: "cancelled" }, paid: { ship: "shipped", cancel: "cancelled" }, shipped: {}, cancelled: {},
};
export function move(status: Status, action: Action): Status {
  const next = moves[status][action];
  if (!next) throw new Error(`cannot ${action} from ${status}`);
  return next;
}
```

## Strategy

```ts
type Fee = (cents: number) => number;
const fees = {
  card: (c) => Math.round(c * 0.029) + 30,
  bank: () => 80,
} satisfies Record<string, Fee>;
export const total = (cents: number, method: keyof typeof fees) => cents + fees[method](cents);
```

## Template Method, and the function form

```ts
export abstract class Import {
  run(raw: string) { return this.parse(raw).filter((r) => this.valid(r)).length; }
  protected abstract parse(raw: string): string[];
  protected valid(row: string) { return row.length > 0; }
}
// preferred when there is no framework base class
export const runImport = (raw: string, parse: (raw: string) => string[], valid = (r: string) => r !== "") =>
  parse(raw).filter((r) => valid(r)).length;
```

## Visitor, as an exhaustive match

```ts
type Expr = { kind: "num"; value: number } | { kind: "add"; left: Expr; right: Expr };
export function evaluate(e: Expr): number {
  switch (e.kind) {
    case "num": return e.value;
    case "add": return evaluate(e.left) + evaluate(e.right);
    default: { const never: never = e; return never; }
  }
}
```
