import { readFileSync } from 'node:fs';

export function parseRow(line) {
  return line.split(',').map((cell) => cell.trim());
}

export function rows(file) {
  const [head, ...lines] = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const names = parseRow(head);
  return lines.map((line) => Object.fromEntries(parseRow(line).map((cell, i) => [names[i], cell])));
}
