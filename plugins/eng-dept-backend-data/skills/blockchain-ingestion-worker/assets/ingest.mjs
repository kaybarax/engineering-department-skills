// EVM ingestion over PostgreSQL. One step() = one transaction: rewind if the chain changed, then one batch.
export class ReorgTooDeep extends Error {}

/** @param {import('viem').PublicClient} chain  @param {import('pg').Pool} pool */
export function createIngestor(chain, pool, {
  chainId, startBlock, confirmations, maxRange, keepBlocks = 2_000, address, project = () => undefined, projections = [],
}) {
  // Tables that project() writes. Names come from code, never from input.
  for (const table of projections) if (!/^[a-z_][a-z0-9_]*$/.test(table)) throw new Error(`bad table name ${table}`);
  if (!(Number.isInteger(confirmations) && confirmations >= 0 && maxRange >= 1 && keepBlocks > maxRange)) throw new Error('invalid options');
  const header = (blockNumber) => chain.getBlock({ blockNumber });

  async function inTransaction(fn) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      // One writer per chain: a second replica waits its turn here, then sees the new checkpoint.
      await db.query('SELECT pg_advisory_xact_lock($1, $2)', [0x1e57, chainId]);
      const result = await fn(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      db.release();
    }
  }

  /** Highest stored block whose hash is still canonical. Only called when the node has every stored block. */
  async function forkPoint(db, last) {
    const { rows } = await db.query('SELECT number, hash FROM ingestion_blocks WHERE chain_id = $1 ORDER BY number DESC', [chainId]);
    for (const row of rows) {
      if ((await header(BigInt(row.number))).hash === row.hash) return BigInt(row.number);
    }
    const oldest = rows.at(-1);
    if (!oldest) return last; // nothing stored to compare with
    if (BigInt(oldest.number) > startBlock) {
      throw new ReorgTooDeep(`no stored block from ${oldest.number} up is canonical; wrong RPC endpoint, or a reorg deeper than keepBlocks`);
    }
    return startBlock - 1n;
  }

  /** Removes everything derived from blocks after `to`. Runs in the same transaction as the checkpoint move. */
  async function rewind(db, to) {
    for (const table of [...projections, 'chain_events', 'ingestion_dlq']) await db.query(`DELETE FROM ${table} WHERE chain_id = $1 AND block_number > $2`, [chainId, to]);
    await db.query('DELETE FROM ingestion_blocks WHERE chain_id = $1 AND number > $2', [chainId, to]);
    await db.query('UPDATE ingestion_checkpoints SET last_block = $2, updated_at = now() WHERE chain_id = $1 AND last_block > $2', [chainId, to]);
  }

  /** @returns {Promise<{rewoundTo?: bigint, from?: bigint, to?: bigint, headBehind?: bigint, events: number}>} no `to`: caught up, or headBehind blocks short */
  function step() {
    return inTransaction(async (db) => {
      const remoteId = await chain.getChainId();
      if (remoteId !== chainId) throw new Error(`RPC serves chain ${remoteId}, expected ${chainId}`);
      const head = await chain.getBlockNumber({ cacheTime: 0 });
      const found = await db.query('SELECT last_block FROM ingestion_checkpoints WHERE chain_id = $1', [chainId]);
      let last = found.rows[0] ? BigInt(found.rows[0].last_block) : startBlock - 1n;
      if (!found.rows[0]) await db.query('INSERT INTO ingestion_checkpoints (chain_id, last_block) VALUES ($1, $2)', [chainId, last]);

      const result = { events: 0 };
      // A node behind the checkpoint proves nothing: a lagging replica looks like a reorg, and a real reorg to a shorter
      // branch is decided when that branch has caught up. Alert when this lasts.
      if (last >= startBlock && head < last) return { ...result, headBehind: last - head };
      if (last >= startBlock) {
        const fork = await forkPoint(db, last);
        if (fork < last) {
          await rewind(db, fork);
          last = fork;
          result.rewoundTo = fork;
        }
      }
      const safe = head - BigInt(confirmations);
      const from = last + 1n;
      if (from > safe) return result;
      const to = from + BigInt(maxRange) - 1n < safe ? from + BigInt(maxRange) - 1n : safe;

      const numbers = Array.from({ length: Number(to - from) + 1 }, (_, i) => from + BigInt(i));
      const blocks = [];
      for (const number of numbers) blocks.push(await header(number));
      const logs = await chain.getLogs({ address, fromBlock: from, toBlock: to });

      // The node may reorganise between calls. Any inconsistency aborts the transaction; the next step retries.
      const previous = await db.query('SELECT hash FROM ingestion_blocks WHERE chain_id = $1 AND number = $2', [chainId, last]);
      let parent = previous.rows[0]?.hash;
      const hashes = new Map();
      for (const block of blocks) {
        if (parent && block.parentHash !== parent) throw new Error(`chain changed while reading block ${block.number}`);
        parent = block.hash;
        hashes.set(block.number, block.hash);
      }
      for (const log of logs) if (hashes.get(log.blockNumber) !== log.blockHash) throw new Error(`log from a replaced block ${log.blockNumber}`);

      for (const block of blocks) await db.query('INSERT INTO ingestion_blocks (chain_id, number, hash) VALUES ($1, $2, $3)', [chainId, block.number, block.hash]);
      for (const log of logs) {
        await db.query('SAVEPOINT event');
        try {
          await db.query(
            `INSERT INTO chain_events (chain_id, block_number, block_hash, tx_hash, log_index, address, topics, data)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
            [chainId, log.blockNumber, log.blockHash, log.transactionHash, log.logIndex, log.address.toLowerCase(), log.topics, log.data]);
          await project(db, log); // decode and write domain rows; they must carry chain_id and block_number
          await db.query('RELEASE SAVEPOINT event');
          result.events += 1;
        } catch (error) {
          await db.query('ROLLBACK TO SAVEPOINT event');
          if (!error.poison) throw error; // database and network faults must not be dead-lettered
          await db.query(
            `INSERT INTO ingestion_dlq (chain_id, block_number, block_hash, log_index, payload, error)
             VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
            [chainId, log.blockNumber, log.blockHash, log.logIndex, JSON.stringify({ ...log, blockNumber: String(log.blockNumber), blockTimestamp: undefined }), error.message]);
        }
      }
      await db.query('UPDATE ingestion_checkpoints SET last_block = $2, updated_at = now() WHERE chain_id = $1', [chainId, to]);
      await db.query('DELETE FROM ingestion_blocks WHERE chain_id = $1 AND number < $2', [chainId, to - BigInt(keepBlocks)]);
      return { ...result, from, to };
    });
  }

  return {
    step,
    /** Re-ingest from to + 1: deletes derived rows after `to`. Stop the worker and get approval first. */
    rewindTo(to) {
      return inTransaction(async (db) => {
        if (to < startBlock - 1n) throw new Error('cannot rewind before startBlock - 1');
        await rewind(db, to);
        if (to >= startBlock) {
          await db.query('INSERT INTO ingestion_blocks (chain_id, number, hash) VALUES ($1, $2, $3) ON CONFLICT (chain_id, number) DO NOTHING', [chainId, to, (await header(to)).hash]);
        }
      });
    },
    /** Non-overlapping loop. Abort the signal to stop after the current transaction. */
    async run(signal, { intervalMs, onStep = () => {}, onError }) {
      let failures = 0;
      while (!signal.aborted) {
        let wait = intervalMs;
        try {
          const result = await step();
          failures = 0;
          onStep(result);
          if (result.to !== undefined) wait = 0;
        } catch (error) {
          if (error instanceof ReorgTooDeep) throw error;
          onError(error);
          wait = Math.random() * Math.min(60_000, 1_000 * 2 ** failures++); // full jitter
        }
        if (wait > 0 && !signal.aborted) await new Promise((resolve) => {
          const timer = setTimeout(done, wait);
          function done() { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); }
          signal.addEventListener('abort', done);
        });
      }
    },
  };
}

/** Throw this from project() for an event that can never be decoded. */
export class PoisonEvent extends Error { poison = true; }
