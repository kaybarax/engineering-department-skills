ALTER TABLE customers ADD COLUMN referred_by TEXT;
CREATE TABLE duplicate_keys (customer_id INTEGER NOT NULL REFERENCES customers (id), key TEXT NOT NULL);
