# Warehouse

Orders, shipments and stock of our clients. A client (`req.client`) may only see its own data; the platform has checked the token already.

- Queue messages may come twice.
- Rates and products come from `src/cache.mjs`.
- The carrier's API: `docs/carrier.md`. Periods in reports include the first and the last day.
- Migrations run on the live database (about 4 million shipments), while the old version is running.
