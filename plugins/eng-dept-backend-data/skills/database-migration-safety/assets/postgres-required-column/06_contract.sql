-- Separate release, with approval and a fresh backup, once nothing reads or writes the old column.
SET lock_timeout = '5s';
SET statement_timeout = '60s';
-- squawk-ignore ban-drop-column
ALTER TABLE users DROP COLUMN name;
