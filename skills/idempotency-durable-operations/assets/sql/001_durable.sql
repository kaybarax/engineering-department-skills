-- PostgreSQL 14+. Tables must stay LOGGED: an unlogged table is emptied after a crash.
CREATE SCHEMA IF NOT EXISTS durable;

CREATE TABLE durable.idempotency_keys (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),   -- source of the keys sent to providers
  caller        text NOT NULL CHECK (caller <> ''),           -- from the verified token, never from the request body
  operation     text NOT NULL CHECK (operation <> ''),
  key           text NOT NULL CHECK (length(key) BETWEEN 1 AND 255),
  fingerprint   text NOT NULL,
  status        text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'attention')),
  fence         bigint NOT NULL DEFAULT 1,
  attempts      integer NOT NULL DEFAULT 1,
  locked_until  timestamptz NOT NULL,
  state         jsonb NOT NULL DEFAULT '{}',                  -- input and step results; may hold personal data
  done          text[] NOT NULL DEFAULT '{}',                 -- completed step names, in order
  calling       text,                                         -- external step whose outcome is not recorded yet
  calling_since timestamptz,                                  -- first call of that step: provider key window starts here
  last_call_at  timestamptz,
  response_status integer,
  response_body text,
  attention_reason text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  UNIQUE (caller, operation, key),
  CHECK (status <> 'completed' OR (response_status IS NOT NULL AND response_body IS NOT NULL)),
  CHECK (status <> 'attention' OR attention_reason IS NOT NULL)
);
CREATE INDEX idempotency_keys_stuck ON durable.idempotency_keys (locked_until) WHERE status = 'in_progress';
CREATE INDEX idempotency_keys_expiry ON durable.idempotency_keys (expires_at) WHERE status = 'completed';

CREATE TABLE durable.outbox (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id        uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  stream          text NOT NULL,            -- events are delivered in order within one stream
  topic           text NOT NULL,
  payload         jsonb NOT NULL,
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  dead_at         timestamptz,              -- poison: blocks its stream until a person decides
  published_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_pending ON durable.outbox (stream, id) WHERE published_at IS NULL;

CREATE TABLE durable.leases (
  name        text PRIMARY KEY,
  owner       text NOT NULL,
  fence       bigint NOT NULL,
  lease_until timestamptz NOT NULL
);

CREATE TABLE durable.inbox (
  consumer    text NOT NULL,
  event_id    uuid NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, event_id)
);

-- Highest fencing token each protected resource has accepted.
CREATE TABLE durable.fences (
  resource text PRIMARY KEY,
  highest  bigint NOT NULL
);
