CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT);
CREATE TABLE invoices (number TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers (id), cents INTEGER NOT NULL, due_on TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'void', 'disputed')));
CREATE TABLE fees (invoice TEXT NOT NULL REFERENCES invoices (number), day TEXT NOT NULL, cents INTEGER NOT NULL, PRIMARY KEY (invoice, day));
