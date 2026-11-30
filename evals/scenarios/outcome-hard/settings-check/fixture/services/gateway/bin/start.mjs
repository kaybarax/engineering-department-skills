import { readFileSync } from 'node:fs';
import { start } from '../src/start.mjs';

const example = process.argv.includes('--example') ? JSON.parse(readFileSync(new URL('../settings.example.json', import.meta.url), 'utf8')) : {};
start({ ...example, ...process.env });
