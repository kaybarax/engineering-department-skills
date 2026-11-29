#!/usr/bin/env bash
# usage: check-db-boundary.sh <app-role>      (libpq variables select the database)
# Read-only. Fails when the application role can get around tenant isolation or the append-only
# audit log. Tables that have tenant_id but are deliberately unprotected go in
# RLS_EXCEPTIONS (comma-separated schema.table), each with a written reason elsewhere.
set -euo pipefail
role="${1:?application role}"
out="$(psql -XAtq -v ON_ERROR_STOP=1 -v role="$role" -v exc="${RLS_EXCEPTIONS:-}" <<'SQL'
with r as (select * from pg_roles where rolname = :'role'),
t as (
  select c.oid, n.nspname || '.' || c.relname as name, c.relowner, c.relrowsecurity, c.relforcerowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
),
p as (
  select 'role does not exist' as problem where not exists (select 1 from r)
  union all select 'role is superuser' from r where rolsuper
  union all select 'role has BYPASSRLS' from r where rolbypassrls
  union all select 'role can become ' || o.rolname || ' (superuser or BYPASSRLS)' from r, pg_roles o
    where (o.rolsuper or o.rolbypassrls) and o.oid <> r.oid and pg_has_role(r.oid, o.oid, 'MEMBER')
  union all select 'role owns or can become owner of ' || t.name from r, t
    where pg_has_role(r.oid, t.relowner, 'MEMBER')
  union all select 'no row security on ' || t.name from t
    join pg_attribute a on a.attrelid = t.oid and a.attname = 'tenant_id' and not a.attisdropped
    where not t.relrowsecurity and t.name <> all (string_to_array(:'exc', ','))
      and exists (select 1 from r where has_table_privilege(r.oid, t.oid, 'SELECT'))
  union all select 'row security not forced on ' || t.name from t
    where t.relrowsecurity and not t.relforcerowsecurity
  union all select 'no policy applies to the role on ' || t.name from t, r
    where t.relrowsecurity and has_table_privilege(r.oid, t.oid, 'SELECT') and not exists (
      select 1 from pg_policy pol where pol.polrelid = t.oid
        and (0 = any (pol.polroles) or exists (
          select 1 from unnest(pol.polroles) x where x <> 0 and pg_has_role(r.oid, x, 'USAGE'))))
  union all select 'role has ' || priv || ' on ' || t.name from r, t, unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) priv
    where t.name like 'audit.%' and has_table_privilege(r.oid, t.oid, priv)
  union all select 'role can read audit partition ' || t.name from r, t
    where t.name like 'audit.logs\_%' and has_table_privilege(r.oid, t.oid, 'SELECT')
  union all select 'audit.logs not found' where to_regclass('audit.logs') is null
  union all select 'no audit partition for next month' where to_regclass('audit.logs') is not null
    and to_regclass('audit.logs_' || to_char(now() at time zone 'UTC' + interval '1 month', 'YYYY_MM')) is null
)
select problem from p;
select 'CHECKED';
SQL
)"
[[ "$out" == *CHECKED ]] || { echo "FAIL: check did not complete" >&2; exit 2; }
problems="${out%CHECKED}"
if [[ -n "$problems" ]]; then printf 'FAIL:\n%s' "$problems" >&2; exit 1; fi
echo "OK: $role is contained"
