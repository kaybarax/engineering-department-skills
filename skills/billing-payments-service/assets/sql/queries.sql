-- Reference statements for the service. Parameters are $n. The worker (src/event-worker.mjs) holds statements 2 to 5 and their tests.

-- 1. Receive: after the signature check. 0 rows = duplicate, still answer 2xx. customer_ref may be NULL.
INSERT INTO billing.webhook_events (provider, provider_event_id, livemode, event_type, object_id, customer_ref, payload)
VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (provider, provider_event_id) DO NOTHING;

-- 2. Claim, its own transaction. The attempt and the lease are committed before any work, so an event that crashes the
--    worker backs off and ends as 'dead' instead of staying at the head of the queue. Order by due time, not by age.
--    $1 lease in ms, $2 maximum attempts. A row returned as 'dead' is alerted, not processed.
UPDATE billing.webhook_events e SET
  status = CASE WHEN e.attempts >= $2 THEN 'dead' ELSE e.status END,
  last_error = CASE WHEN e.attempts >= $2 THEN coalesce(e.last_error, 'worker died on every attempt') ELSE e.last_error END,
  attempts = e.attempts + 1, next_attempt_at = clock_timestamp() + $1 * interval '1 millisecond'
FROM (SELECT provider, provider_event_id FROM billing.webhook_events WHERE status = 'pending' AND next_attempt_at <= clock_timestamp()
      ORDER BY next_attempt_at, received_at LIMIT 1 FOR UPDATE SKIP LOCKED) due
WHERE e.provider = due.provider AND e.provider_event_id = due.provider_event_id RETURNING e.*;

-- 3. Lock the CUSTOMER, then read the provider, in the transaction that writes. Not the event's object: an invoice event and
--    a subscription event change the same entitlements, and two locks would let the older read be written last.
SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2 || ':' || $3, 0)); -- provider, livemode, customer_ref

-- 4. Finish, same transaction as the subscription, entitlements, ledger and outbox rows. $3 is the attempt from the claim.
--    0 rows = the lease was lost and another worker has it: roll back.
UPDATE billing.webhook_events SET status = 'processed', processed_at = clock_timestamp(), last_error = NULL
WHERE provider = $1 AND provider_event_id = $2 AND attempts = $3 AND status = 'pending';

-- 5. Fail, after the rollback, its own transaction. $4 backoff in ms (with jitter), $5 error text, $6 maximum attempts.
UPDATE billing.webhook_events SET last_error = left($5, 500), next_attempt_at = clock_timestamp() + $4 * interval '1 millisecond',
  status = CASE WHEN attempts >= $6 THEN 'dead' ELSE 'pending' END
WHERE provider = $1 AND provider_event_id = $2 AND attempts = $3 AND status = 'pending';

-- 6. Redrive one dead event after the cause is fixed and a person agreed. The inbox row is the same, so nothing is posted twice.
UPDATE billing.webhook_events SET status = 'pending', attempts = 0, next_attempt_at = clock_timestamp()
WHERE provider = $1 AND provider_event_id = $2 AND status = 'dead';

-- 7. Trial balance: must return no rows.
SELECT asset_code FROM billing.ledger_postings GROUP BY asset_code
HAVING sum(CASE direction WHEN 'debit' THEN amount_minor ELSE -amount_minor END) <> 0;
