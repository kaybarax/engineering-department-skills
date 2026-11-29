-- PostgreSQL. Constraints that keep the state machine safe under concurrency.
-- Lock the intent row (SELECT ... FOR UPDATE) before applying a transfer or reserving a refund.
CREATE TABLE payment_intents (
  id uuid PRIMARY KEY,
  merchant_id text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  chain_id bigint NOT NULL,
  token_address text NOT NULL CHECK (token_address = lower(token_address)),
  deposit_address text NOT NULL CHECK (deposit_address = lower(deposit_address)),
  expected_minor numeric(78,0) NOT NULL CHECK (expected_minor > 0),
  status text NOT NULL CHECK (status IN ('AWAITING_FUNDS','CONFIRMING','SETTLED','UNDERPAID','EXPIRED','CANCELLED','LATE_PAYMENT','REVERSAL_REVIEW')),
  expires_at timestamptz NOT NULL,
  UNIQUE (merchant_id, idempotency_key),
  UNIQUE (chain_id, deposit_address)
);
CREATE TABLE payment_transfers (
  chain_id bigint NOT NULL,
  tx_hash text NOT NULL CHECK (tx_hash = lower(tx_hash)),
  log_index integer NOT NULL,
  intent_id uuid NOT NULL REFERENCES payment_intents(id),
  block_hash text NOT NULL,
  block_time timestamptz NOT NULL,
  amount_minor numeric(78,0) NOT NULL CHECK (amount_minor > 0),
  finalized boolean NOT NULL,
  late boolean NOT NULL,
  PRIMARY KEY (chain_id, tx_hash, log_index)
);
CREATE TABLE payment_refunds (
  intent_id uuid NOT NULL REFERENCES payment_intents(id),
  idempotency_key text NOT NULL,
  to_address text NOT NULL CHECK (to_address = lower(to_address)),
  amount_minor numeric(78,0) NOT NULL CHECK (amount_minor > 0),
  status text NOT NULL CHECK (status IN ('REQUESTED','APPROVED','REJECTED','SUBMITTED','CONFIRMED','FAILED')),
  requested_by text NOT NULL CHECK (btrim(requested_by) <> ''),
  approved_by text CHECK (btrim(approved_by) <> '' AND lower(btrim(approved_by)) <> lower(btrim(requested_by))),
  tx_hash text UNIQUE CHECK (tx_hash = lower(tx_hash)),
  replaced_tx_hash text,
  failure_proof text,
  CHECK (status NOT IN ('SUBMITTED','CONFIRMED') OR tx_hash IS NOT NULL),
  CHECK (status <> 'FAILED' OR failure_proof IS NOT NULL),
  CHECK (status NOT IN ('APPROVED','SUBMITTED','CONFIRMED','FAILED') OR approved_by IS NOT NULL),
  PRIMARY KEY (intent_id, idempotency_key)
);
CREATE TABLE journal_lines (
  entry_id uuid NOT NULL,
  line_no integer NOT NULL,
  account text NOT NULL,
  asset text NOT NULL,
  amount_minor numeric(78,0) NOT NULL CHECK (amount_minor <> 0),
  PRIMARY KEY (entry_id, line_no)
);
CREATE FUNCTION journal_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM journal_lines WHERE entry_id = NEW.entry_id GROUP BY asset HAVING sum(amount_minor) <> 0) THEN
    RAISE EXCEPTION 'journal entry % does not balance', NEW.entry_id;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER journal_balanced AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_balanced();
CREATE FUNCTION journal_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'journal_lines is append-only'; END $$;
CREATE TRIGGER journal_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON journal_lines
  FOR EACH STATEMENT EXECUTE FUNCTION journal_append_only();
CREATE TABLE payment_outbox (
  intent_id uuid NOT NULL REFERENCES payment_intents(id),
  type text NOT NULL,
  payload jsonb NOT NULL,
  published_at timestamptz,
  PRIMARY KEY (intent_id, type)
);
