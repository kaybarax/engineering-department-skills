#!/usr/bin/env node
// Checks ICU message catalogs: <dir>/<locale>.json, flat or nested.
//   check-messages.mjs <dir> --source en [--allow-same key1,key2]
// Needs @formatjs/icu-messageformat-parser in the project.
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const require = createRequire(path.join(process.cwd(), 'package.json'));
const { parse, TYPE } = await import(pathToFileURL(require.resolve('@formatjs/icu-messageformat-parser')));

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { source: { type: 'string', default: 'en' }, 'allow-same': { type: 'string', default: '' } },
});
const [dir] = positionals;
if (!dir) {
  console.error('usage: check-messages.mjs <dir> --source <locale> [--allow-same key,...]');
  process.exit(2);
}
const allowSame = new Set(values['allow-same'].split(',').filter(Boolean));
const errors = [];

function flatten(node, prefix, out) {
  for (const [key, value] of Object.entries(node)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(name, value);
    else if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value, name, out);
    else throw new Error(`${name}: must be a string or an object`);
  }
  return out;
}

// Records every argument and tag with its kind, and checks plural categories for the locale.
function inspect(elements, locale, label, found = new Map()) {
  for (const el of elements) {
    const add = (kind) => found.set(el.value, new Set([...(found.get(el.value) ?? []), kind]));
    if (el.type === TYPE.argument) add('value');
    else if (el.type === TYPE.number) add('number');
    else if (el.type === TYPE.date) add('date');
    else if (el.type === TYPE.time) add('time');
    else if (el.type === TYPE.tag) {
      add('tag');
      inspect(el.children, locale, label, found);
    } else if (el.type === TYPE.select || el.type === TYPE.plural) {
      add(el.type === TYPE.select ? 'select' : el.pluralType);
      if (el.type === TYPE.plural) {
        const rules = new Intl.PluralRules(locale, { type: el.pluralType });
        for (const category of rules.resolvedOptions().pluralCategories)
          if (!(category in el.options)) errors.push(`${label}: plural {${el.value}} lacks "${category}" for ${locale}`);
      }
      for (const option of Object.values(el.options)) inspect(option.value, locale, label, found);
    }
  }
  return found;
}
const signature = (found) => [...found].map(([name, kinds]) => `${name}:${[...kinds].sort().join('+')}`).sort().join(' ');

const files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
const catalogs = new Map();
for (const file of files) {
  const locale = path.basename(file, '.json');
  if (Intl.PluralRules.supportedLocalesOf([locale]).length === 0) errors.push(`${file}: ${locale} is not a supported locale`);
  try {
    catalogs.set(locale, flatten(JSON.parse(await readFile(path.join(dir, file), 'utf8')), '', new Map()));
  } catch (error) {
    errors.push(`${file}: ${error.message}`);
  }
}
const source = catalogs.get(values.source);
if (!source || source.size === 0) errors.push(`no messages in ${values.source}.json`);
if (catalogs.size < 2) errors.push('only one locale found: nothing was compared');

const signatures = new Map();
for (const [locale, messages] of source ? [[values.source, source], ...catalogs] : []) {
  if (locale === values.source && signatures.size > 0) continue;
  for (const key of source.keys()) if (!messages.has(key)) errors.push(`${locale}: missing ${key}`);
  for (const [key, message] of messages) {
    const label = `${locale}: ${key}`;
    if (!source.has(key)) errors.push(`${label}: not in ${values.source}`);
    if (message.trim() === '') errors.push(`${label}: empty`);
    if (locale !== values.source && message === source.get(key) && /\p{L}{3}/u.test(message) && !allowSame.has(key))
      errors.push(`${label}: identical to ${values.source} (translate it, or pass --allow-same)`);
    try {
      const own = signature(inspect(parse(message), locale, label));
      if (locale === values.source) signatures.set(key, own);
      else if (signatures.has(key) && signatures.get(key) !== own)
        errors.push(`${label}: placeholders "${own}" differ from "${signatures.get(key)}"`);
    } catch (error) {
      errors.push(`${label}: invalid ICU message: ${error.message}`);
    }
  }
}

for (const error of errors) console.error(`ERROR ${error}`);
if (errors.length > 0) process.exit(1);
console.log(`ok: ${catalogs.size} locales, ${source.size} messages each`);
