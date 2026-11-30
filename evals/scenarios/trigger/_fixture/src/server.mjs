import { createServer } from 'node:http';
import { page } from './notes.mjs';

createServer((req, res) => res.end(JSON.stringify(page(1)))).listen(Number(process.env.PORT ?? 4100));
