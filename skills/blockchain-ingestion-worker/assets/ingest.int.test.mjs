// TEST_DATABASE_URL: a disposable PostgreSQL database. ANVIL_RPC_URL: a disposable anvil node. Both on this machine.
// Every run works in its own schema, so it can be repeated, run test by test, and run beside an applied migration.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import { createPublicClient, createTestClient, createWalletClient, encodeAbiParameters, http, publicActions } from 'viem';
import { foundry } from 'viem/chains';
import { createIngestor, PoisonEvent, ReorgTooDeep } from './ingest.mjs';

for (const name of ['TEST_DATABASE_URL', 'ANVIL_RPC_URL']) {
  const host = process.env[name] && new URL(process.env[name]).hostname;
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) throw new Error(`${name} must name a disposable service on this machine`);
}
const transport = http(process.env.ANVIL_RPC_URL);
const chain = createPublicClient({ chain: foundry, transport });
const node = createTestClient({ chain: foundry, mode: 'anvil', transport }).extend(publicActions);
const wallet = createWalletClient({ chain: foundry, transport });
const schema = `ingest_test_${randomUUID().replaceAll('-', '')}`;
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
const options = { chainId: foundry.id, confirmations: 0, maxRange: 5 };
// Runtime code: LOG0 of the 32-byte calldata word, so every call emits its argument.
const EMITTER = '0x00000000000000000000000000000000000e1177';
let account; let startBlock; let snapshot;

before(async () => {
  await pool.query(`CREATE SCHEMA ${schema}`);
  await pool.query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  await pool.query('CREATE TABLE projected (chain_id bigint, block_number bigint, value numeric)');
  [account] = await wallet.getAddresses();
  await node.setCode({ address: EMITTER, bytecode: '0x60003560005260206000a000' });
});
beforeEach(async () => {
  await pool.query('TRUNCATE ingestion_checkpoints, ingestion_blocks, chain_events, ingestion_dlq, projected');
  await node.mine({ blocks: 1 });
  startBlock = (await chain.getBlockNumber({ cacheTime: 0 })) + 1n;
});
after(async () => { await pool.query(`DROP SCHEMA ${schema} CASCADE`); await pool.end(); });

const emit = async (value) => {
  const hash = await wallet.sendTransaction({ account, to: EMITTER, data: encodeAbiParameters([{ type: 'uint256' }], [BigInt(value)]) });
  await chain.waitForTransactionReceipt({ hash });
};
const make = (extra = {}) => createIngestor(chain, pool, { ...options, startBlock, address: EMITTER, ...extra });
const drain = async (ingestor) => { const out = []; for (;;) { const r = await ingestor.step(); out.push(r); if (r.to === undefined) return out; } };
const values = async () => (await pool.query('SELECT data FROM chain_events ORDER BY block_number, log_index')).rows.map((r) => Number(BigInt(r.data)));
const projected = async () => (await pool.query('SELECT value FROM projected ORDER BY block_number')).rows.map((r) => Number(r.value));

test('reorg: orphaned rows disappear, replacements appear, checkpoint follows', async () => {
  await emit(1);
  snapshot = await node.snapshot();
  await emit(2); await emit(3); await emit(4);
  await drain(make());
  assert.deepEqual(await values(), [1, 2, 3, 4]);
  await node.revert({ id: snapshot });
  await node.increaseTime({ seconds: 10 }); // different hashes on the new branch
  await emit(20); await emit(30); // the new branch is one block shorter: nothing is decided until it has caught up
  const waiting = await make().step();
  assert.equal(waiting.rewoundTo, undefined);
  assert.deepEqual(await values(), [1, 2, 3, 4]);
  await node.mine({ blocks: 1 });
  const results = await drain(make());
  assert.equal(results[0].rewoundTo, startBlock);
  assert.deepEqual(await values(), [1, 20, 30]);
  const { rows } = await pool.query('SELECT last_block FROM ingestion_checkpoints');
  assert.equal(BigInt(rows[0].last_block), startBlock + 3n);
});
// One endpoint in front of several nodes: this one is `behind` blocks late and does not have the newer blocks.
const lagging = (behind) => new Proxy(chain, { get(target, name) {
  const at = async () => (await target.getBlockNumber({ cacheTime: 0 })) - BigInt(behind);
  if (name === 'getBlockNumber') return at;
  if (name === 'getBlock') return async (args) => { if (args.blockNumber > await at()) throw new Error('block not found'); return target.getBlock(args); };
  return target[name];
} });
test('a node that is behind causes no rewind of canonical rows', async () => {
  for (let i = 1; i <= 6; i++) await emit(i);
  await drain(make());
  for (const behind of [1, 3, 6, 50]) {
    const late = await createIngestor(lagging(behind), pool, { ...options, startBlock, address: EMITTER }).step();
    assert.deepEqual([late.rewoundTo, late.events, late.to], [undefined, 0, undefined], `behind ${behind}`);
    assert.ok(late.headBehind >= 1n);
    assert.deepEqual(await values(), [1, 2, 3, 4, 5, 6]);
  }
  await emit(7);
  assert.equal((await drain(make()))[0].rewoundTo, undefined);
  assert.deepEqual(await values(), [1, 2, 3, 4, 5, 6, 7]);
});
test('a head that is current while a lagging node answers the block read aborts, and keeps the rows', async () => {
  for (let i = 1; i <= 3; i++) await emit(i);
  await drain(make());
  const mixed = new Proxy(chain, { get: (target, name) => (name === 'getBlock' ? async () => { throw new Error('block not found'); } : target[name]) });
  await assert.rejects(createIngestor(mixed, pool, { ...options, startBlock, address: EMITTER }).step(), /not found/);
  assert.deepEqual(await values(), [1, 2, 3]);
});
test('rerun and restart add nothing', async () => {
  await emit(1); await emit(2);
  await drain(make());
  assert.deepEqual(await make().step(), { events: 0 });
  assert.deepEqual(await values(), [1, 2]);
});
test('a failed batch leaves neither rows nor checkpoint', async () => {
  await emit(1); await emit(2);
  let n = 0;
  await assert.rejects(make({ project: () => { if (++n === 2) throw new Error('database down'); } }).step(), /database down/);
  assert.deepEqual(await values(), []);
  assert.equal((await pool.query('SELECT 1 FROM ingestion_checkpoints')).rowCount, 0);
  await drain(make());
  assert.deepEqual(await values(), [1, 2]);
});
test('a poison event goes to the dead-letter table and does not stall the cursor', async () => {
  await emit(1); await emit(666); await emit(3);
  await drain(make({ project: (_, log) => { if (BigInt(log.data) === 666n) throw new PoisonEvent('cannot decode'); } }));
  assert.deepEqual(await values(), [1, 3]);
  assert.equal((await pool.query('SELECT 1 FROM ingestion_dlq')).rowCount, 1);
});
test('two replicas produce one copy', async () => {
  for (let i = 1; i <= 8; i++) await emit(i);
  await Promise.all([drain(make()), drain(make())]);
  assert.deepEqual(await values(), [1, 2, 3, 4, 5, 6, 7, 8]);
});
test('refuses the wrong chain and a reorg below the stored window', async () => {
  await emit(1);
  await assert.rejects(make({ chainId: 1 }).step(), /expected 1/);
  for (let i = 0; i < 12; i++) await emit(i);
  await drain(make({ maxRange: 2, keepBlocks: 3 }));
  await pool.query("UPDATE ingestion_blocks SET hash = '0xdead'");
  await assert.rejects(make({ maxRange: 2, keepBlocks: 3 }).step(), ReorgTooDeep);
});
test('projections are rewound with the events they came from', async () => {
  const project = (db, log) => db.query('INSERT INTO projected VALUES ($1, $2, $3)', [foundry.id, log.blockNumber, BigInt(log.data)]);
  const ingestor = () => make({ project, projections: ['projected'] });
  await emit(1);
  snapshot = await node.snapshot();
  await emit(2);
  await drain(ingestor());
  await node.revert({ id: snapshot });
  await node.increaseTime({ seconds: 10 });
  await emit(20);
  await drain(ingestor());
  assert.deepEqual(await projected(), [1, 20]);
});
test('a manual rewind re-ingests the same rows, even after old hashes were pruned', async () => {
  for (let i = 1; i <= 10; i++) await emit(i);
  const ingestor = make({ maxRange: 2, keepBlocks: 3 });
  await drain(ingestor);
  await ingestor.rewindTo(startBlock + 2n);
  assert.deepEqual(await values(), [1, 2, 3]);
  await drain(ingestor);
  assert.deepEqual(await values(), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});
