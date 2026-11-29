-- Full scan without blocking writes. Fails, changing nothing, if the backfill missed a row.
SET lock_timeout = '5s';
SET statement_timeout = '30min';
ALTER TABLE users VALIDATE CONSTRAINT users_display_name_present;
