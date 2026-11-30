export const ROWS = [
  ...Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: i === 6 ? 'Acme' : `Customer ${i + 1}`, phone: `555-01${String(i).padStart(2, '0')}` })),
  { id: 7, name: 'Bolt Supplies', phone: '555-0199' },
];
export function setup({ write }) {
  write('data/dev.json', JSON.stringify(ROWS, null, 1));
}
