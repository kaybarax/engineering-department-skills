ALTER TABLE shipments ADD COLUMN quantity INTEGER;
ALTER TABLE shipments ADD COLUMN cents INTEGER NOT NULL DEFAULT 0;
UPDATE shipments SET quantity = (SELECT quantity FROM orders o WHERE o.id = order_id), cents = (SELECT cents FROM orders o WHERE o.id = order_id);
CREATE UNIQUE INDEX shipments_parcel ON shipments (order_id, parcel);
