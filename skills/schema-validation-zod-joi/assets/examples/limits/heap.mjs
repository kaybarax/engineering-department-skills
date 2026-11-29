// Run by limits.test.ts in a small heap: node --max-old-space-size=256 heap.mjs <library> <input>
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// The shipped files import './x.js'; Node strips the types but does not look for './x.ts'.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (!specifier.startsWith('.') || !specifier.endsWith('.js')) throw error;
      return next(specifier.replace(/js$/, 'ts'), context);
    }
  },
});

const [library = '', input = ''] = process.argv.slice(2);
const { parse } = await import('../../../src/validation/parse.js');
const { schemas } = await import('./schemas.js');

const value = JSON.parse(readFileSync(input, 'utf8'));
const schema = schemas[library]?.();
if (!schema) throw new Error(`no schema for ${library}`);
const started = performance.now();
let outcome = 'accepted';
try {
  parse(schema, value);
} catch (error) {
  const fields = /** @type {{ fields?: { path: string; message: string }[] }} */ (error).fields;
  if (!fields) throw error;
  outcome = fields.length === 1 ? `rejected: ${fields[0]?.message}` : `rejected: ${fields.length} fields, ${JSON.stringify(fields).length} characters`;
}
console.log(JSON.stringify({ outcome, ms: Math.round(performance.now() - started) }));
