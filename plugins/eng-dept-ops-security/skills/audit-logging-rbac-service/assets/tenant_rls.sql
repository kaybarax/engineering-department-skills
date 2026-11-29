-- Row-level security for one tenant-scoped table. Replace public.items. Run as the migration
-- role; the application connects as app_rw, which must not own the table.
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items FORCE ROW LEVEL SECURITY; -- otherwise the owner bypasses the policy
CREATE POLICY tenant_isolation ON public.items TO app_rw
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.items TO app_rw;
-- Per request, inside the transaction (safe with transaction pooling):
--   SELECT set_config('app.tenant_id', $1, true);
