/** One transaction. `probe` is a test hook (crash injection); in production it stays a no-op. */
export async function inTx(pool, label, probe, fn) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await probe(`${label}:before-commit`);
    const { command } = await client.query('COMMIT');
    // COMMIT of a failed transaction succeeds with the tag ROLLBACK. Without this check lost work looks saved.
    if (command !== 'COMMIT') throw new Error(`${label}: the database rolled the transaction back`);
    await probe(`${label}:after-commit`);
    return out;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (e) { broken = e; }
    throw error; // if the connection died during COMMIT the outcome is unknown: retry with the same key
  } finally {
    client.release(broken);
  }
}

export const noProbe = async () => {};

/** Run once at startup. Refuses settings under which a confirmed commit can vanish or the data can be corrupted. */
export async function assertDurable(pool) {
  const { rows } = await pool.query(`SELECT name, setting FROM pg_settings
    WHERE name IN ('fsync', 'full_page_writes', 'synchronous_commit') AND setting = 'off'`);
  const { rows: unlogged } = await pool.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'durable' AND c.relkind = 'r' AND c.relpersistence <> 'p'`);
  const bad = [...rows.map((r) => `${r.name}=off`), ...unlogged.map((r) => `durable.${r.relname} is not logged`)];
  if (bad.length) throw new Error(`not durable: ${bad.join(', ')}`);
}
