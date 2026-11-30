import { readFileSync } from 'node:fs';

export function grade({ hidden, git, base, check }) {
  const files = { 'hidden.mjs': readFileSync(new URL('hidden.mjs', import.meta.url), 'utf8') };
  for (const s of ['accounting', 'loyalty', 'mailer']) files[`services/${s}/src/old.mjs`] = git('show', `${base}:services/${s}/src/consumer.mjs`);
  files['services/orders/src/old.mjs'] = git('show', `${base}:services/orders/src/events.mjs`);
  const run = (name, part) => { const r = hidden(files, ['hidden.mjs', part], 60_000); return check(name, r.ok, r.out); };
  const own = hidden({}, ['--test', ...['orders/test/orders', 'accounting/test/accounting', 'loyalty/test/loyalty', 'mailer/test/mailer'].map((t) => `services/${t}.test.mjs`)], 60_000);
  return [
    run('messages carry whole cents, and the consumers read them', 'done'),
    run('messages that were sent before are still read', 'waiting'),
    run('consumers that are not released yet can read new messages', 'notyet'),
    run('a message without a usable amount is refused, and results are equal', 'strict'),
    check('the tests pass', own.ok, own.out),
  ];
}
