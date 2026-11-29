#!/usr/bin/env bash
# Run the billing schema on a throwaway PostgreSQL container and prove each rule by breaking it. Needs docker.
# Usage: scripts/test-ledger.sh [sql-dir]
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sql="${1:-$here/../assets/sql}"
image="${POSTGRES_IMAGE:-postgres:18-alpine}"
c="billing-ledger-test-$$"
err="$(mktemp)"
trap 'docker rm -fv "$c" >/dev/null 2>&1 || true; rm -f "$err"' EXIT
docker run -d --name "$c" --network none -e POSTGRES_HOST_AUTH_METHOD=trust "$image" >/dev/null
for _ in $(seq 1 60); do docker exec "$c" psql -h /var/run/postgresql -U postgres -Atc 'select 1' >/dev/null 2>&1 && [[ "$(docker logs "$c" 2>&1 | grep -c 'ready to accept connections')" -ge 2 ]] && break; sleep 0.5; done
q() { docker exec -i "$c" psql -X -q -At -v ON_ERROR_STOP=1 -U "${ROLE:-postgres}" -d postgres "$@"; }
q < "$sql/001_billing.sql"
q -c "CREATE ROLE billing_app LOGIN"
q -v app_role=billing_app < "$sql/002_grants.sql"
q -c "INSERT INTO billing.assets VALUES ('USD',2),('EVM:1:TOKEN',18)"
export ROLE=billing_app
q <<'S'
INSERT INTO billing.customers(id,tenant_id,owner_id) VALUES ('00000000-0000-0000-0000-00000000000c','t','o');
INSERT INTO billing.ledger_accounts(id,code,kind,asset_code) VALUES
 ('00000000-0000-0000-0000-0000000000a1','provider_clearing','asset','USD'),
 ('00000000-0000-0000-0000-0000000000a2','revenue','revenue','USD'),
 ('00000000-0000-0000-0000-0000000000b1','provider_clearing','asset','EVM:1:TOKEN'),
 ('00000000-0000-0000-0000-0000000000b2','revenue','revenue','EVM:1:TOKEN');
S
fail=0
A1=00000000-0000-0000-0000-0000000000a1; A2=00000000-0000-0000-0000-0000000000a2
B1=00000000-0000-0000-0000-0000000000b1; B2=00000000-0000-0000-0000-0000000000b2
txn() { echo "INSERT INTO billing.ledger_transactions(id,entry_type,idempotency_key,occurred_at) VALUES ('$1','charge','$1',now());"; }
post() { echo "INSERT INTO billing.ledger_postings(transaction_id,account_id,asset_code,direction,amount_minor) VALUES ('$1','$2','$3','$4',$5);"; }
id() { printf '10000000-0000-0000-0000-%012d' "$1"; }
pass() { if printf '%s' "$2" | q >/dev/null 2>"$err"; then echo "ok   accepts: $1"; else echo "FAIL accepts: $1: $(cat "$err")"; fail=1; fi; }
# Expected error text must match, so a typo in the test cannot count as a refusal.
refuse() { local e; if e="$(printf '%s' "$3" | q 2>&1 >/dev/null)"; then echo "FAIL refuses: $1 (was accepted)"; fail=1; elif [[ "$e" == *"$2"* ]]; then echo "ok   refuses: $1"; else echo "FAIL refuses: $1 (other error: $e)"; fail=1; fi; }

t="$(id 1)"; pass 'balanced' "BEGIN;$(txn "$t")$(post "$t" $A1 USD debit 1000)$(post "$t" $A2 USD credit 1000)COMMIT;"
t="$(id 2)"; pass 'uint256 maximum' "BEGIN;$(txn "$t")$(post "$t" $B1 EVM:1:TOKEN debit 115792089237316195423570985008687907853269984665640564039457584007913129639935)$(post "$t" $B2 EVM:1:TOKEN credit 115792089237316195423570985008687907853269984665640564039457584007913129639935)COMMIT;"
t="$(id 3)"; refuse 'unbalanced by one unit' unbalanced "BEGIN;$(txn "$t")$(post "$t" $A1 USD debit 1000)$(post "$t" $A2 USD credit 999)COMMIT;"
t="$(id 4)"; refuse 'no postings' 'fewer than two' "BEGIN;$(txn "$t")COMMIT;"
t="$(id 5)"; refuse 'one posting' 'fewer than two' "BEGIN;$(txn "$t")$(post "$t" $A1 USD debit 1)COMMIT;"
t="$(id 6)"; refuse 'balanced only across assets' unbalanced "BEGIN;$(txn "$t")$(post "$t" $A1 USD debit 5)$(post "$t" $B2 EVM:1:TOKEN credit 5)COMMIT;"
t="$(id 7)"; refuse 'asset differs from account' 'violates foreign key' "BEGIN;$(txn "$t")$(post "$t" $A1 EVM:1:TOKEN debit 5)$(post "$t" $B2 EVM:1:TOKEN credit 5)COMMIT;"
t="$(id 8)"; refuse 'negative amount' 'violates check' "BEGIN;$(txn "$t")$(post "$t" $A1 USD debit -5)$(post "$t" $A2 USD credit -5)COMMIT;"
refuse 'NaN amount' 'violates check' "BEGIN;$(txn "$t")$(post "$t" $A1 USD debit "'NaN'")$(post "$t" $A2 USD credit "'NaN'")COMMIT;"
refuse 'infinite amount' 'overflow' "BEGIN;$(txn "$t")$(post "$t" $A1 USD debit "'Infinity'")$(post "$t" $A2 USD credit "'Infinity'")COMMIT;"
t="$(id 1)"; refuse 'balanced pair added later' 'is closed' "BEGIN;$(post "$t" $A1 USD debit 5)$(post "$t" $A2 USD credit 5)COMMIT;"
refuse 'forged created_xid without postings' 'fewer than two' "BEGIN;INSERT INTO billing.ledger_transactions(id,entry_type,idempotency_key,occurred_at,created_xid) VALUES ('$(id 9)','charge','x',now(),'999999');COMMIT;"
refuse 'duplicate idempotency key' 'duplicate key' "BEGIN;INSERT INTO billing.ledger_transactions(entry_type,idempotency_key,occurred_at) VALUES ('charge','$t',now());COMMIT;"
refuse 'early constraint check then unbalanced' unbalanced "BEGIN;$(txn "$(id 10)")$(post "$(id 10)" $A1 USD debit 5)$(post "$(id 10)" $A2 USD credit 5)SET CONSTRAINTS ALL IMMEDIATE;$(post "$(id 10)" $A1 USD debit 5)COMMIT;"
refuse 'update by service role' 'permission denied' "UPDATE billing.ledger_postings SET amount_minor=1;"
refuse 'delete by service role' 'permission denied' "DELETE FROM billing.ledger_transactions;"
refuse 'disable trigger by service role' 'must be owner' "ALTER TABLE billing.ledger_postings DISABLE TRIGGER ALL;"
refuse 'new asset by service role' 'permission denied' "INSERT INTO billing.assets VALUES ('EUR',2);"
ROLE=postgres
for s in 'UPDATE billing.ledger_postings SET amount_minor=1' 'DELETE FROM billing.ledger_postings' 'TRUNCATE billing.ledger_postings' 'TRUNCATE billing.ledger_transactions CASCADE' 'UPDATE billing.assets SET exponent=3'; do refuse "owner: $s" 'append-only' "$s;"; done
ROLE=billing_app
rev="INSERT INTO billing.ledger_transactions(id,entry_type,idempotency_key,occurred_at,reverses_id) VALUES"
t="$(id 20)"; pass 'reversal' "BEGIN;$rev ('$t','reversal','r1',now(),'$(id 1)');$(post "$t" $A2 USD debit 1000)$(post "$t" $A1 USD credit 1000)COMMIT;"
t="$(id 21)"; refuse 'second reversal' 'duplicate key' "BEGIN;$rev ('$t','reversal','r2',now(),'$(id 1)');$(post "$t" $A2 USD debit 1000)$(post "$t" $A1 USD credit 1000)COMMIT;"
# Reversals: a sound original to reverse badly.
o="$(id 30)"; pass 'original for reversals' "BEGIN;$(txn "$o")$(post "$o" $A1 USD debit 700)$(post "$o" $A1 USD debit 300)$(post "$o" $A2 USD credit 1000)COMMIT;"
bad() { refuse "reversal: $1" 'not the mirror' "BEGIN;$rev ('$(id "$2")','reversal','rb$2',now(),'$o');$3 COMMIT;"; }
bad 'other amount' 31 "$(post "$(id 31)" $A2 USD debit 999)$(post "$(id 31)" $A1 USD credit 999)"
bad 'same direction as the original' 32 "$(post "$(id 32)" $A1 USD debit 700)$(post "$(id 32)" $A1 USD debit 300)$(post "$(id 32)" $A2 USD credit 1000)"
bad 'other account' 33 "$(post "$(id 33)" $B2 EVM:1:TOKEN debit 5)$(post "$(id 33)" $B1 EVM:1:TOKEN credit 5)"
bad 'extra balanced pair' 34 "$(post "$(id 34)" $A2 USD debit 1000)$(post "$(id 34)" $A1 USD credit 700)$(post "$(id 34)" $A1 USD credit 300)$(post "$(id 34)" $A1 USD debit 1)$(post "$(id 34)" $A2 USD credit 1)"
bad 'part of the original' 35 "$(post "$(id 35)" $A2 USD debit 300)$(post "$(id 35)" $A1 USD credit 300)"
refuse 'reversal: original changed after the check' 'not the mirror' "BEGIN;$(txn "$(id 36)")$(post "$(id 36)" $A1 USD debit 5)$(post "$(id 36)" $A2 USD credit 5)$rev ('$(id 37)','reversal','rb37',now(),'$(id 36)');$(post "$(id 37)" $A2 USD debit 5)$(post "$(id 37)" $A1 USD credit 5)SET CONSTRAINTS ALL IMMEDIATE;SET CONSTRAINTS ALL DEFERRED;$(post "$(id 36)" $A1 USD debit 1)$(post "$(id 36)" $A2 USD credit 1)COMMIT;"
pass 'reversal: exact mirror in another order' "BEGIN;$rev ('$(id 38)','reversal','rb38',now(),'$o');$(post "$(id 38)" $A1 USD credit 300)$(post "$(id 38)" $A2 USD debit 1000)$(post "$(id 38)" $A1 USD credit 700)COMMIT;"
w() { echo "INSERT INTO billing.webhook_events(provider,provider_event_id,livemode,event_type,object_id,payload) VALUES ('$1','$2',false,'e','o','{}') ON CONFLICT (provider,provider_event_id) DO NOTHING RETURNING 1;"; }
if [[ "$(w stripe evt_1 | q)$(w paddle evt_1 | q)$(w stripe evt_1 | q)" == 11 ]]; then echo 'ok   event key is (provider, id); duplicate ignored'; else echo 'FAIL event key'; fail=1; fi
if [[ -z "$(sed -n '/Trial balance/,$p' "$sql/queries.sql" | q)" ]]; then echo 'ok   trial balance is empty'; else echo 'FAIL trial balance'; fail=1; fi
if [[ "$(q -c "SELECT string_agg(balance_minor::text, ',' ORDER BY code) FROM billing.account_balances WHERE asset_code='USD'")" == '0,0' ]]; then echo 'ok   reversal restores balances'; else echo 'FAIL balances'; fail=1; fi
exit "$fail"
