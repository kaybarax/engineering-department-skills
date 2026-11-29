-- Billing schema: webhook inbox, subscriptions, entitlements, double-entry ledger. PostgreSQL 15+.
-- Run by the migration role. The service connects as a different role (see 002_grants.sql): a table owner can disable triggers.
BEGIN;
CREATE SCHEMA billing;

-- Money is NUMERIC(78,0) minor units: BIGINT overflows at about 9.22 units of an 18-decimal token; uint256 needs 78 digits.
CREATE TABLE billing.assets (
  code     text PRIMARY KEY CHECK (code ~ '^[A-Z0-9][A-Z0-9:._-]{1,79}$'), -- 'USD', 'JPY', or 'EVM:1:0XA0B8...' per chain and contract
  exponent smallint NOT NULL CHECK (exponent BETWEEN 0 AND 36)
);

CREATE TABLE billing.customers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  text NOT NULL,
  owner_id   text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, owner_id)
);
CREATE TABLE billing.provider_customers ( -- one owner may exist at several providers
  provider             text NOT NULL,
  livemode             boolean NOT NULL,
  provider_customer_id text NOT NULL,
  customer_id          uuid NOT NULL REFERENCES billing.customers,
  PRIMARY KEY (provider, livemode, provider_customer_id),
  UNIQUE (customer_id, provider, livemode)
);

CREATE TABLE billing.subscriptions (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id              uuid NOT NULL REFERENCES billing.customers,
  provider                 text NOT NULL,
  livemode                 boolean NOT NULL,
  provider_subscription_id text NOT NULL,
  plan_code                text NOT NULL,
  status                   text NOT NULL CHECK (status IN ('incomplete','incomplete_expired','trialing','active','past_due','unpaid','paused','canceled')),
  current_period_end       timestamptz,
  cancel_at_period_end     boolean NOT NULL DEFAULT false,
  synced_at                timestamptz NOT NULL, -- when the provider's current state was read; never an event timestamp
  UNIQUE (provider, livemode, provider_subscription_id)
);
CREATE TABLE billing.entitlements (
  customer_id     uuid NOT NULL REFERENCES billing.customers,
  feature_key     text NOT NULL,
  limit_value     numeric(78,0),
  expires_at      timestamptz,
  subscription_id uuid REFERENCES billing.subscriptions,
  PRIMARY KEY (customer_id, feature_key)
);

CREATE TABLE billing.webhook_events (
  provider          text NOT NULL,
  provider_event_id text NOT NULL, -- unique only within a provider; on-chain: chainId:txHash:logIndex
  livemode          boolean NOT NULL,
  event_type        text NOT NULL,
  object_id         text NOT NULL, -- what to re-fetch
  customer_ref      text,          -- provider customer the object belongs to: the lock key. NULL until resolved
  payload           jsonb NOT NULL,
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processed','ignored','dead')),
  attempts          integer NOT NULL DEFAULT 0, -- counted when claimed, so an event that kills the worker is counted too
  next_attempt_at   timestamptz NOT NULL DEFAULT now(), -- also the lease of a claimed event
  last_error        text,
  received_at       timestamptz NOT NULL DEFAULT now(),
  processed_at      timestamptz,
  PRIMARY KEY (provider, provider_event_id)
);
CREATE INDEX webhook_events_pending ON billing.webhook_events (next_attempt_at, received_at) WHERE status = 'pending';

-- Ledger ------------------------------------------------------------------
CREATE TABLE billing.ledger_accounts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('asset','liability','equity','revenue','expense')),
  asset_code  text NOT NULL REFERENCES billing.assets,
  customer_id uuid REFERENCES billing.customers,
  UNIQUE NULLS NOT DISTINCT (code, asset_code, customer_id),
  UNIQUE (id, asset_code)
);
CREATE TABLE billing.ledger_transactions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_type      text NOT NULL CHECK (entry_type IN ('charge','refund','dispute_opened','dispute_won','dispute_lost','fee','payout','credit','adjustment','reversal')),
  idempotency_key text NOT NULL UNIQUE,
  provider        text,
  provider_ref    text,
  reverses_id     uuid UNIQUE REFERENCES billing.ledger_transactions, -- a transaction can be reversed once
  occurred_at     timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_xid     xid8 NOT NULL, -- set by trigger; blocks adding postings later
  CHECK ((entry_type = 'reversal') = (reverses_id IS NOT NULL))
);
CREATE TABLE billing.ledger_postings (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_id uuid NOT NULL REFERENCES billing.ledger_transactions,
  account_id     uuid NOT NULL,
  asset_code     text NOT NULL,
  direction      text NOT NULL CHECK (direction IN ('debit','credit')),
  amount_minor   numeric(78,0) NOT NULL CHECK (amount_minor > 0 AND amount_minor <> 'NaN'),
  FOREIGN KEY (account_id, asset_code) REFERENCES billing.ledger_accounts (id, asset_code)
);
CREATE INDEX ledger_postings_txn ON billing.ledger_postings (transaction_id);
CREATE INDEX ledger_postings_account ON billing.ledger_postings (account_id, id);

CREATE FUNCTION billing.stamp_xid() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.created_xid := pg_current_xact_id();
  RETURN NEW;
END $$;
CREATE TRIGGER stamp_xid BEFORE INSERT ON billing.ledger_transactions FOR EACH ROW EXECUTE FUNCTION billing.stamp_xid();

CREATE FUNCTION billing.same_xact_only() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM billing.ledger_transactions t WHERE t.id = NEW.transaction_id AND t.created_xid = pg_current_xact_id()) THEN
    RAISE EXCEPTION 'ledger transaction % is closed or unknown', NEW.transaction_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER same_xact_only BEFORE INSERT ON billing.ledger_postings FOR EACH ROW EXECUTE FUNCTION billing.same_xact_only();

-- Checked at commit: at least two postings, and debits = credits in every asset.
CREATE FUNCTION billing.assert_balanced() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  txn uuid := CASE WHEN TG_TABLE_NAME = 'ledger_transactions' THEN (to_jsonb(NEW)->>'id')::uuid ELSE (to_jsonb(NEW)->>'transaction_id')::uuid END;
  bad text;
  r record;
BEGIN
  IF (SELECT count(*) FROM billing.ledger_postings WHERE transaction_id = txn) < 2 THEN
    RAISE EXCEPTION 'ledger transaction % has fewer than two postings', txn USING ERRCODE = 'check_violation';
  END IF;
  SELECT string_agg(asset_code, ',') INTO bad FROM (
    SELECT asset_code FROM billing.ledger_postings WHERE transaction_id = txn GROUP BY asset_code
    HAVING sum(CASE direction WHEN 'debit' THEN amount_minor ELSE -amount_minor END) <> 0) s;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'ledger transaction % is unbalanced in %', txn, bad USING ERRCODE = 'check_violation';
  END IF;
  -- A reversal is the original with debit and credit swapped: same accounts, assets and amounts, nothing more or less.
  -- Checked from both sides, so the original cannot be changed after its reversal was checked.
  FOR r IN SELECT id, reverses_id FROM billing.ledger_transactions WHERE (id = txn AND reverses_id IS NOT NULL) OR reverses_id = txn LOOP
    IF EXISTS (
      (SELECT account_id, asset_code, amount_minor, CASE direction WHEN 'debit' THEN 'credit' ELSE 'debit' END FROM billing.ledger_postings WHERE transaction_id = r.reverses_id
       EXCEPT ALL SELECT account_id, asset_code, amount_minor, direction FROM billing.ledger_postings WHERE transaction_id = r.id)
      UNION ALL
      (SELECT account_id, asset_code, amount_minor, direction FROM billing.ledger_postings WHERE transaction_id = r.id
       EXCEPT ALL SELECT account_id, asset_code, amount_minor, CASE direction WHEN 'debit' THEN 'credit' ELSE 'debit' END FROM billing.ledger_postings WHERE transaction_id = r.reverses_id)
    ) THEN
      RAISE EXCEPTION 'ledger transaction % is not the mirror of %', r.id, r.reverses_id USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER balanced AFTER INSERT ON billing.ledger_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION billing.assert_balanced();
CREATE CONSTRAINT TRIGGER balanced AFTER INSERT ON billing.ledger_postings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION billing.assert_balanced();

CREATE FUNCTION billing.refuse_change() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: the ledger is append-only, post a reversal', TG_OP, TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON billing.ledger_transactions FOR EACH STATEMENT EXECUTE FUNCTION billing.refuse_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON billing.ledger_postings FOR EACH STATEMENT EXECUTE FUNCTION billing.refuse_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON billing.ledger_accounts FOR EACH STATEMENT EXECUTE FUNCTION billing.refuse_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON billing.assets FOR EACH STATEMENT EXECUTE FUNCTION billing.refuse_change();

CREATE VIEW billing.account_balances AS
SELECT a.id, a.code, a.kind, a.asset_code, a.customer_id,
       coalesce(sum(CASE WHEN (p.direction = 'debit') = (a.kind IN ('asset','expense')) THEN p.amount_minor ELSE -p.amount_minor END), 0) AS balance_minor
FROM billing.ledger_accounts a LEFT JOIN billing.ledger_postings p ON p.account_id = a.id GROUP BY a.id;
COMMIT;
