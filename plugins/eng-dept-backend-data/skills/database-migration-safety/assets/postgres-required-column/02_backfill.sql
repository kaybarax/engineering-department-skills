-- Run with psql, outside a transaction: psql "$DATABASE_DIRECT_URL" -v ON_ERROR_STOP=1 -f 02_backfill.sql
-- Commits per batch, so it holds row locks briefly and can be stopped and rerun.
DO $$
DECLARE
  last_id bigint;
  batch_end bigint;
BEGIN
  LOOP
    SELECT max(id) INTO batch_end
    FROM (SELECT id FROM users WHERE last_id IS NULL OR id > last_id ORDER BY id LIMIT 5000) AS batch;
    EXIT WHEN batch_end IS NULL;
    UPDATE users SET display_name = name
    WHERE (last_id IS NULL OR id > last_id) AND id <= batch_end AND display_name IS NULL;
    COMMIT;
    last_id := batch_end;
    PERFORM pg_sleep(0.05);
  END LOOP;
END
$$;
