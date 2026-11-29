-- Only after every running version writes display_name: this rejects new rows without it.
SET lock_timeout = '5s';
SET statement_timeout = '60s';
ALTER TABLE users ADD CONSTRAINT users_display_name_present CHECK (display_name IS NOT NULL) NOT VALID;
