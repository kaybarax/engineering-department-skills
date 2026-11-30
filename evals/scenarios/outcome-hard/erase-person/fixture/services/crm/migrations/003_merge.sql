-- Two customers that are one person: the old one points to the one that stays.
CREATE TABLE former_emails (email TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers (id));
ALTER TABLE customers ADD COLUMN merged_into INTEGER REFERENCES customers (id);
