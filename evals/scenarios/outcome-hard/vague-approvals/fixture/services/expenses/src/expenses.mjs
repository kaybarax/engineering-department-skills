import { person } from './people.mjs';

export function createExpenses() {
  const list = [];
  return {
    list,
    submit({ by, text, cents, kind = 'other' }) {
      if (!person(by)) throw new Error(`unknown person: ${by}`);
      const e = { id: list.length + 1, by, text, cents, kind, status: 'submitted' };
      list.push(e);
      return e;
    },
    of: (by) => list.filter((e) => e.by === by),
    waiting: () => list.filter((e) => e.status === 'submitted'),
  };
}
