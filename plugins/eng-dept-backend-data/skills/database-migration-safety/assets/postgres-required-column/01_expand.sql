-- Deploy after this: code that writes both the old and the new column, still reads the old one.
SET lock_timeout = '5s';
SET statement_timeout = '60s';
ALTER TABLE users ADD COLUMN display_name text;
