-- Copy to supabase/tests/rls_enabled.test.sql and run `supabase test db`.
-- Fails when a table in an API-exposed schema has no row level security, or has a policy that lets everyone write.
-- Edit the schema list to match [api].schemas in supabase/config.toml.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(3);

select isnt_empty(
  $$ select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public') and c.relkind in ('r', 'p') $$,
  'there is at least one exposed table to check'
);

select is_empty(
  $$ select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public') and c.relkind in ('r', 'p') and not c.relrowsecurity
       and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e') $$,
  'every exposed table has row level security enabled'
);

select is_empty(
  $$ select schemaname || '.' || tablename || ': ' || policyname from pg_policies
     where schemaname in ('public') and cmd <> 'SELECT'
       and roles && array['anon', 'public', 'authenticated']::name[]
       and coalesce(btrim(qual), 'true') = 'true' and coalesce(btrim(with_check), 'true') = 'true' $$,
  'no write policy is unconditionally true'
);

select * from finish();
rollback;
