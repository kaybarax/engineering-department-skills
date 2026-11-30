export const people = [
  { id: 'ann', role: 'staff', lead: 'bob', country: 'DE' },
  { id: 'bob', role: 'lead', lead: 'eve', country: 'DE' },
  { id: 'cid', role: 'staff', lead: null, country: 'AT' },
  { id: 'fay', role: 'finance', lead: 'eve', country: 'DE' },
  { id: 'eve', role: 'owner', lead: null, country: 'DE' },
];
export const person = (id) => people.find((p) => p.id === id);
