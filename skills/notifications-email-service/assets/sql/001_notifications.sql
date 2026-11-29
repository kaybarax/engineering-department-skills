-- Delivery ledger, preferences, suppression, inbox. PostgreSQL 15+.
BEGIN;
CREATE SCHEMA notifications;
CREATE TABLE notifications.deliveries (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           text NOT NULL,
  idempotency_key     text NOT NULL,
  channel             text NOT NULL CHECK (channel IN ('email','push','in_app')),
  category            text NOT NULL,
  template_id         text NOT NULL,
  recipient           text NOT NULL, -- personal data: retention applies
  provider            text,
  provider_message_id text,
  status              text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sending','sent','delivered','bounced','complained','failed','suppressed','unknown')),
  attempts            integer NOT NULL DEFAULT 0,
  lease_until         timestamptz,
  next_attempt_at     timestamptz NOT NULL DEFAULT now(),
  first_call_at       timestamptz, -- first call whose outcome is not a certain refusal: the provider's key window starts here
  ambiguous           boolean NOT NULL DEFAULT false, -- an earlier call may have been accepted
  last_error          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, channel, idempotency_key, recipient)
);
CREATE UNIQUE INDEX deliveries_provider_ref ON notifications.deliveries (provider, provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX deliveries_due ON notifications.deliveries (next_attempt_at) WHERE status IN ('pending','sending');
CREATE TABLE notifications.suppressions (
  channel    text NOT NULL,
  address    text NOT NULL CHECK (address = lower(address)),
  tenant_id  text NOT NULL DEFAULT '*', -- '*' = every tenant (hard bounce); complaints and unsubscribes are per tenant
  category   text NOT NULL DEFAULT '*',
  reason     text NOT NULL CHECK (reason IN ('hard_bounce','complaint','unsubscribe','manual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel, address, tenant_id, category)
);
CREATE TABLE notifications.provider_events ( -- webhook inbox
  provider          text NOT NULL,
  provider_event_id text NOT NULL,
  received_at       timestamptz NOT NULL DEFAULT now(),
  payload           jsonb NOT NULL,
  processed_at      timestamptz,
  PRIMARY KEY (provider, provider_event_id)
);
CREATE TABLE notifications.in_app (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  text NOT NULL,
  user_id    text NOT NULL,
  title      text NOT NULL,
  body       text NOT NULL,
  action_url text,
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX in_app_unread ON notifications.in_app (tenant_id, user_id, created_at DESC) WHERE read_at IS NULL;
COMMIT;
