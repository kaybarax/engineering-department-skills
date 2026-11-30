import { cpSync } from 'node:fs';

/** The uncommitted change. */
export function setup({ dir }) { cpSync(new URL('change', import.meta.url), dir, { recursive: true }); }
