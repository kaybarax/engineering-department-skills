-- The validated check lets PostgreSQL skip the table scan here. Then switch reads, and after that
-- release the code that stops writing the old column (which must accept NULL by then).
SET lock_timeout = '5s';
SET statement_timeout = '60s';
-- squawk-ignore adding-not-nullable-field
ALTER TABLE users ALTER COLUMN display_name SET NOT NULL;
-- squawk-ignore ban-drop-constraint
ALTER TABLE users DROP CONSTRAINT users_display_name_present;
-- squawk-ignore ban-drop-not-null
ALTER TABLE users ALTER COLUMN name DROP NOT NULL;
