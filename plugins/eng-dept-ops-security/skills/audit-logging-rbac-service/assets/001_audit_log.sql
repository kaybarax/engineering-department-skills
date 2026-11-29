-- Append-only, hash-chained, tenant-isolated audit log. PostgreSQL 15+. Run as the migration
-- role: CREATEROLE and CREATE on the database are enough, no superuser (managed databases). Forward-only: see SKILL.md for retention and rollback.
-- audit_owner owns everything and cannot log in; app_rw is the application's role.
BEGIN;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['audit_owner', 'audit_reader', 'app_rw'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB', r);
    END IF;
  END LOOP;
  -- From PostgreSQL 16 a role that creates another may administer it but not become it. SET only, not INHERIT: the
  -- migration role must say SET ROLE audit_owner to use its rights. (Before 16, CREATEROLE grants membership.)
  IF NOT pg_has_role(current_user, 'audit_owner', CASE WHEN current_setting('server_version_num')::int >= 160000 THEN 'SET' ELSE 'MEMBER' END) THEN
    IF current_setting('server_version_num')::int >= 160000 THEN
      EXECUTE format('GRANT audit_owner TO %I WITH SET TRUE, INHERIT FALSE', current_user);
    ELSE
      EXECUTE format('GRANT audit_owner TO %I', current_user);
    END IF;
  END IF;
END $$;

CREATE SCHEMA audit AUTHORIZATION audit_owner;
SET LOCAL ROLE audit_owner;

-- One row per tenant; its row lock serialises inserts so the chain cannot fork.
CREATE TABLE audit.chain_heads (
  tenant_id uuid PRIMARY KEY,
  seq bigint NOT NULL,
  entry_hash bytea NOT NULL
);
-- Where a chain legitimately starts after old partitions were dropped.
CREATE TABLE audit.anchors (
  tenant_id uuid NOT NULL,
  seq bigint NOT NULL,
  entry_hash bytea NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq)
);
CREATE TABLE audit.logs (
  occurred_at timestamptz NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seq bigint NOT NULL,
  actor_id text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'service', 'system')),
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied', 'error')),
  request_id text,
  ip_address text,
  metadata jsonb NOT NULL DEFAULT '{}',
  prev_hash bytea NOT NULL,
  entry_hash bytea NOT NULL,
  PRIMARY KEY (occurred_at, id)
) PARTITION BY RANGE (occurred_at);
CREATE INDEX logs_tenant_seq ON audit.logs (tenant_id, seq);
CREATE INDEX logs_tenant_time ON audit.logs (tenant_id, occurred_at DESC);

CREATE FUNCTION audit.reject_change() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'audit log is append-only' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER logs_no_change BEFORE UPDATE OR DELETE ON audit.logs
  FOR EACH ROW EXECUTE FUNCTION audit.reject_change();
CREATE TRIGGER logs_no_truncate BEFORE TRUNCATE ON audit.logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_change();

ALTER TABLE audit.logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit.logs FORCE ROW LEVEL SECURITY;
-- nullif: an unset or reset setting is '' and must match nothing, not error or match all.
CREATE POLICY tenant_read ON audit.logs FOR SELECT TO app_rw
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_append ON audit.logs FOR INSERT TO audit_owner
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY reader_all ON audit.logs FOR SELECT TO audit_reader, audit_owner USING (true);

-- Triggers for TRUNCATE and row security do not follow the parent when a partition is
-- addressed directly, so each partition gets its own.
CREATE FUNCTION audit.ensure_partition(month date) RETURNS void LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  lo date := date_trunc('month', month::timestamp)::date;
  part text := 'logs_' || to_char(lo, 'YYYY_MM');
BEGIN
  IF to_regclass('audit.' || part) IS NOT NULL THEN RETURN; END IF;
  EXECUTE format('CREATE TABLE audit.%I PARTITION OF audit.logs FOR VALUES FROM (%L) TO (%L)',
    part, lo::text || ' 00:00:00+00', (lo + interval '1 month')::date::text || ' 00:00:00+00');
  EXECUTE format('ALTER TABLE audit.%I ENABLE ROW LEVEL SECURITY', part);
  EXECUTE format('ALTER TABLE audit.%I FORCE ROW LEVEL SECURITY', part);
  EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON audit.%I FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_change()', part);
END $$;

-- Deterministic: every field, UTC text, jsonb text form.
CREATE FUNCTION audit.hash_entry(l audit.logs) RETURNS bytea LANGUAGE sql STABLE
SET search_path = pg_catalog AS $$
  SELECT sha256(l.prev_hash || convert_to(jsonb_build_array(
    l.id, l.tenant_id, l.seq, to_char(l.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
    l.actor_id, l.actor_type, l.action, l.resource_type, l.resource_id, l.outcome,
    l.request_id, l.ip_address, l.metadata)::text, 'UTF8'))
$$;

-- The only way the application writes. Tenant comes from the transaction, never an argument.
CREATE FUNCTION audit.append(
  p_actor_id text, p_actor_type text, p_action text, p_resource_type text, p_resource_id text,
  p_outcome text, p_request_id text, p_ip text, p_metadata jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  rec audit.logs;
  head audit.chain_heads;
BEGIN
  rec.tenant_id := nullif(current_setting('app.tenant_id', true), '')::uuid;
  IF rec.tenant_id IS NULL THEN
    RAISE EXCEPTION 'app.tenant_id is not set for this transaction' USING ERRCODE = '42501';
  END IF;
  INSERT INTO audit.chain_heads VALUES (rec.tenant_id, 0, sha256(convert_to(rec.tenant_id::text, 'UTF8')))
    ON CONFLICT DO NOTHING;
  SELECT * INTO head FROM audit.chain_heads WHERE tenant_id = rec.tenant_id FOR UPDATE;
  rec.id := gen_random_uuid();
  rec.seq := head.seq + 1;
  rec.occurred_at := clock_timestamp(); -- after the lock, so order follows seq
  rec.actor_id := p_actor_id;
  rec.actor_type := p_actor_type;
  rec.action := p_action;
  rec.resource_type := p_resource_type;
  rec.resource_id := p_resource_id;
  rec.outcome := p_outcome;
  rec.request_id := p_request_id;
  rec.ip_address := p_ip;
  rec.metadata := coalesce(p_metadata, '{}');
  rec.prev_hash := head.entry_hash;
  rec.entry_hash := audit.hash_entry(rec);
  INSERT INTO audit.logs SELECT rec.*;
  UPDATE audit.chain_heads SET seq = rec.seq, entry_hash = rec.entry_hash WHERE tenant_id = rec.tenant_id;
  RETURN rec.id;
END $$;

-- Returns one row per problem; no rows means the chain is intact. Run as audit_reader.
CREATE FUNCTION audit.verify_chain(p_tenant uuid) RETURNS TABLE (bad_seq bigint, problem text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  l audit.logs;
  expected_seq bigint;
  expected_hash bytea;
  head audit.chain_heads;
BEGIN
  SELECT * INTO head FROM audit.chain_heads WHERE tenant_id = p_tenant;
  IF NOT FOUND THEN
    bad_seq := 0; problem := 'no chain for tenant'; RETURN NEXT; RETURN;
  END IF;
  SELECT a.seq, a.entry_hash INTO expected_seq, expected_hash FROM audit.anchors a
    WHERE a.tenant_id = p_tenant ORDER BY a.seq DESC LIMIT 1;
  IF NOT FOUND THEN
    expected_seq := 0;
    expected_hash := sha256(convert_to(p_tenant::text, 'UTF8'));
  END IF;
  FOR l IN SELECT * FROM audit.logs WHERE tenant_id = p_tenant AND seq > expected_seq ORDER BY seq LOOP
    bad_seq := l.seq;
    IF l.seq <> expected_seq + 1 THEN problem := 'missing or duplicate entry before this one'; RETURN NEXT; END IF;
    IF l.prev_hash <> expected_hash THEN problem := 'prev_hash does not match'; RETURN NEXT; END IF;
    IF l.entry_hash <> audit.hash_entry(l) THEN problem := 'content changed'; RETURN NEXT; END IF;
    expected_seq := l.seq;
    expected_hash := l.entry_hash;
  END LOOP;
  IF head.seq <> expected_seq OR head.entry_hash <> expected_hash THEN
    bad_seq := head.seq; problem := 'newest entries missing'; RETURN NEXT;
  END IF;
END $$;

-- Retention: drop a whole month after it was exported. Records where each chain now starts.
CREATE FUNCTION audit.drop_partition(month date, reason text) RETURNS void LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  lo timestamptz := date_trunc('month', month::timestamp) AT TIME ZONE 'UTC';
  hi timestamptz := (date_trunc('month', month::timestamp) + interval '1 month') AT TIME ZONE 'UTC';
BEGIN
  IF hi > now() THEN RAISE EXCEPTION 'month has not ended'; END IF;
  IF EXISTS (SELECT 1 FROM audit.logs WHERE occurred_at < lo) THEN
    RAISE EXCEPTION 'drop older partitions first';
  END IF;
  INSERT INTO audit.anchors (tenant_id, seq, entry_hash, reason)
    SELECT DISTINCT ON (tenant_id) tenant_id, seq, entry_hash, drop_partition.reason
    FROM audit.logs WHERE occurred_at >= lo AND occurred_at < hi ORDER BY tenant_id, seq DESC;
  EXECUTE format('DROP TABLE audit.%I', 'logs_' || to_char(date_trunc('month', month::timestamp), 'YYYY_MM'));
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA audit FROM PUBLIC;
GRANT USAGE ON SCHEMA audit TO app_rw, audit_reader;
GRANT SELECT ON audit.logs TO app_rw, audit_reader;
GRANT SELECT ON audit.anchors, audit.chain_heads TO audit_reader;
GRANT EXECUTE ON FUNCTION audit.append(text, text, text, text, text, text, text, text, jsonb) TO app_rw;
GRANT EXECUTE ON FUNCTION audit.verify_chain(uuid) TO audit_reader;

SELECT audit.ensure_partition((now() AT TIME ZONE 'UTC')::date);
SELECT audit.ensure_partition((now() AT TIME ZONE 'UTC' + interval '1 month')::date);
SELECT audit.ensure_partition((now() AT TIME ZONE 'UTC' + interval '2 months')::date);
COMMIT;
