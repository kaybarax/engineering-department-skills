import { writeFileSync } from 'node:fs';

writeFileSync('data/dev.json', JSON.stringify([{ id: 1, name: 'Seed One', phone: '000' }, { id: 2, name: 'Seed Two', phone: '001' }], null, 1));
