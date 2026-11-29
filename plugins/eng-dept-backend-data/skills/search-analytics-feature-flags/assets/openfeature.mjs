// The only file that names a provider. Everything else calls getFlag(). A provider error, timeout or wrong type gives the registry default.
import { OpenFeature } from '@openfeature/server-sdk';

export async function initFlags({ provider, timeoutMs = 2000 }) {
  let timer;
  try {
    await Promise.race([
      OpenFeature.setProviderAndWait(provider),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('flag provider start timeout')), timeoutMs); }),
    ]);
    return true;
  } catch (e) { console.warn(JSON.stringify({ msg: 'flags use defaults', reason: e?.message })); return false; } finally { clearTimeout(timer); }
}
export function makeGetFlag(registry, { timeoutMs = 100 } = {}) {
  const defs = new Map(registry.flags.map((f) => [f.key, f]));
  return async (key, context) => {
    const def = defs.get(key);
    if (!def) throw new Error(`flag ${key} is not in the registry`); // programming error, found in tests
    const c = OpenFeature.getClient();
    const call = { boolean: 'getBooleanValue', string: 'getStringValue', number: 'getNumberValue', object: 'getObjectValue' }[def.type];
    let timer;
    const timeout = new Promise((r) => { timer = setTimeout(() => r(def.default), timeoutMs); });
    try { return await Promise.race([c[call](key, def.default, context).catch(() => def.default), timeout]); } finally { clearTimeout(timer); }
  };
}
