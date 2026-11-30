CREATE TABLE partner_prices (partner_id TEXT NOT NULL REFERENCES partners (id), product_id TEXT NOT NULL REFERENCES products (id), cents INTEGER NOT NULL, PRIMARY KEY (partner_id, product_id));
