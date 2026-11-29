import { open, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { noProbe } from './tx.mjs';

/** Readers see the old file or the new one, never a part. Durable once this resolves (local file systems). */
export async function writeFileAtomic(path, data, { mode = 0o600, probe = noProbe } = {}) {
  const dir = dirname(path);
  const temp = join(dir, `.${basename(path)}.${randomUUID()}.tmp`); // same directory: rename is atomic only inside one file system
  try {
    const file = await open(temp, 'wx', mode);
    try {
      await file.writeFile(data);
      await probe('file:written');
      await file.sync();
    } finally { await file.close(); }
    await probe('file:before-rename');
    await rename(temp, path);
    await probe('file:renamed');
  } catch (e) { await rm(temp, { force: true }); throw e; }
  const handle = await open(dir, 'r'); // without this the rename itself can be lost on power failure
  try { await handle.sync(); } finally { await handle.close(); }
}
