-- The only send order. Insert, claim, call, record. Parameters are psql variables here; bind them in code.
-- :window = how long the provider keeps idempotency keys minus a safety margin ('23 hours' for 24). '0 seconds' = it has no keys.
-- It is checked at the claim, not only in the sweeper: a job can wait in a queue for longer than the window.
-- 1. Insert. Safe to repeat.
INSERT INTO notifications.deliveries (tenant_id, idempotency_key, channel, category, template_id, recipient)
VALUES (:'tenant', :'key', 'email', :'category', :'template', lower(:'recipient'))
ON CONFLICT (tenant_id, channel, idempotency_key, recipient) DO NOTHING;

-- 2. Claim. 0 rows = someone else has it, it is finished, not due, or the window is over: acknowledge the job and stop.
--    The result carries the attempt number; statements 5 and 6 need it.
UPDATE notifications.deliveries d SET status = 'sending', attempts = attempts + 1, lease_until = clock_timestamp() + interval '2 minutes',
  first_call_at = coalesce(first_call_at, clock_timestamp()), provider = :'provider', updated_at = clock_timestamp()
WHERE d.tenant_id = :'tenant' AND d.channel = 'email' AND d.idempotency_key = :'key' AND d.recipient = lower(:'recipient') AND d.status = 'pending'
  AND d.next_attempt_at <= clock_timestamp()
  AND (d.first_call_at IS NULL -- never called, or every call was certainly refused
       OR (d.provider = :'provider' AND clock_timestamp() + interval '2 minutes' < d.first_call_at + :'window'::interval))
  AND NOT EXISTS (SELECT 1 FROM notifications.suppressions s WHERE s.channel = 'email' AND s.address = d.recipient
                  AND s.tenant_id IN ('*', d.tenant_id) AND s.category IN ('*', d.category))
RETURNING d.id, d.attempts;

-- 3. COMMIT, then call the provider with Idempotency-Key = delivery id, a timeout below the lease and the SDK's own retries off.
--    Then record in a new transaction: accepted -> 5; certainly not accepted (429, connection refused) -> 6; permanent 4xx -> failed.
--    Timeout, reset, 5xx: the outcome is unknown. Record nothing; the sweeper decides.

-- 4. Sweeper. A worker died or the outcome is unknown: inside the window back to pending (safe to repeat), otherwise unknown,
--    for a person or a provider lookup. Never resend blindly. Pending rows whose window ended while waiting become visible too.
UPDATE notifications.deliveries SET
  status = CASE WHEN provider = :'provider' AND clock_timestamp() + interval '2 minutes' < first_call_at + :'window'::interval THEN 'pending' ELSE 'unknown' END,
  ambiguous = true, lease_until = NULL, updated_at = clock_timestamp()
WHERE (status = 'sending' AND lease_until < clock_timestamp())
   OR (status = 'pending' AND ambiguous AND (provider <> :'provider' OR clock_timestamp() + interval '2 minutes' >= first_call_at + :'window'::interval));

-- 5. Accepted. True no matter who holds the lease now. Safe to repeat; never moves a final status back.
UPDATE notifications.deliveries SET status = 'sent', provider_message_id = :'message_id', lease_until = NULL, updated_at = clock_timestamp()
WHERE tenant_id = :'tenant' AND channel = 'email' AND idempotency_key = :'key' AND recipient = lower(:'recipient') AND status IN ('sending','pending','unknown');

-- 6. Certainly not accepted. Only the current claim may release the row. An earlier unknown call keeps its window.
UPDATE notifications.deliveries SET status = 'pending', lease_until = NULL, next_attempt_at = clock_timestamp() + :'backoff'::interval,
  first_call_at = CASE WHEN ambiguous THEN first_call_at END, last_error = :'error', updated_at = clock_timestamp()
WHERE tenant_id = :'tenant' AND channel = 'email' AND idempotency_key = :'key' AND recipient = lower(:'recipient') AND status = 'sending' AND attempts = :attempts;

-- 7. Suppressed rows are closed explicitly, so they are visible. An unknown earlier call stays unknown.
UPDATE notifications.deliveries d SET status = 'suppressed', updated_at = clock_timestamp()
WHERE d.status = 'pending' AND NOT d.ambiguous AND EXISTS (SELECT 1 FROM notifications.suppressions s WHERE s.channel = d.channel AND s.address = d.recipient
  AND s.tenant_id IN ('*', d.tenant_id) AND s.category IN ('*', d.category));

-- 8. Due rows to put on the queue again (timer, with the sweeper): a claim that found nothing acknowledged its job.
SELECT tenant_id, channel, idempotency_key, recipient FROM notifications.deliveries
WHERE status = 'pending' AND next_attempt_at <= clock_timestamp() ORDER BY next_attempt_at LIMIT 500;
