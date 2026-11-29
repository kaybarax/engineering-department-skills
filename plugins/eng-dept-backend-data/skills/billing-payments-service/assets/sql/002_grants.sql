-- Least privilege for the running service. Set the role name: psql -v app_role=billing_app -f 002_grants.sql
-- The role must exist, must not own the schema and must not be a superuser.
GRANT USAGE ON SCHEMA billing TO :"app_role";
GRANT SELECT ON ALL TABLES IN SCHEMA billing TO :"app_role";
GRANT INSERT, UPDATE ON billing.customers, billing.provider_customers, billing.subscriptions, billing.webhook_events TO :"app_role";
GRANT INSERT, UPDATE, DELETE ON billing.entitlements TO :"app_role";
GRANT INSERT ON billing.ledger_accounts, billing.ledger_transactions, billing.ledger_postings TO :"app_role";
