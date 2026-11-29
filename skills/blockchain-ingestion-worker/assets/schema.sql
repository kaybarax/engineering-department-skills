CREATE TABLE ingestion_checkpoints (
  chain_id   bigint PRIMARY KEY,
  last_block bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Recent block hashes, so the fork point can be found by comparison instead of guessed.
CREATE TABLE ingestion_blocks (
  chain_id bigint NOT NULL,
  number   bigint NOT NULL,
  hash     text   NOT NULL,
  PRIMARY KEY (chain_id, number)
);
-- Every row written from chain data carries block_number, so a rewind can delete it.
CREATE TABLE chain_events (
  chain_id     bigint NOT NULL,
  block_number bigint NOT NULL,
  block_hash   text   NOT NULL,
  tx_hash      text   NOT NULL,
  log_index    integer NOT NULL,
  address      text   NOT NULL,
  topics       text[] NOT NULL,
  data         text   NOT NULL,
  PRIMARY KEY (chain_id, block_hash, log_index)
);
CREATE INDEX chain_events_block ON chain_events (chain_id, block_number);
CREATE TABLE ingestion_dlq (
  chain_id     bigint NOT NULL,
  block_number bigint NOT NULL,
  block_hash   text   NOT NULL,
  log_index    integer NOT NULL,
  payload      jsonb  NOT NULL,
  error        text   NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chain_id, block_hash, log_index)
);
