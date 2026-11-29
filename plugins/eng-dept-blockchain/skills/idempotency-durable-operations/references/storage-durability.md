# What "committed" means

| Engine | Acknowledged means, by default | Survives process kill | Survives loss of the primary |
|---|---|---|---|
| PostgreSQL ([WAL](https://www.postgresql.org/docs/current/runtime-config-wal.html), [standby](https://www.postgresql.org/docs/current/warm-standby.html)) | `synchronous_commit=on`: WAL flushed locally, plus flushed on the synchronous standbys **if** `synchronous_standby_names` is set | yes | only with synchronous standbys; replication is asynchronous by default |
| MongoDB ([write concern](https://www.mongodb.com/docs/manual/reference/write-concern/)) | `w: "majority"`; drops to `w: 1` in some sets with arbiters | yes with journaling | majority: yes. `w: 1`: can be rolled back |
| Redis ([persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/)) | in memory. AOF off in the default configuration; `everysec` when on | AOF: up to about one second may go; snapshots only: minutes | no. `WAIT`/`WAITAOF` reduce loss, they are [not strong consistency](https://redis.io/docs/latest/commands/waitaof/) |

Traps:
- PostgreSQL `remote_write`, `local`, `remote_apply` mean the same as `on` while `synchronous_standby_names` is empty.
- With a required standby missing, commits wait. Cancelling the wait **keeps the commit locally and the client gets success with only a WARNING** (reproduced by `scripts/test-storage.sh`; `statement_timeout` did not end the wait). Failover can then lose it.
- `synchronous_commit=off` loses recent confirmed commits but stays consistent; `fsync=off` can corrupt the cluster. Unlogged tables are emptied after a crash.
- MongoDB `wtimeout` error: the write is not undone and may still succeed. `writeConcernMajorityJournalDefault: false` allows majority writes to be lost.
- Redis is not the place for the only copy of an idempotency key that protects money: eviction, failover or one lost second re-opens the window.
- After a failover or a restore from backup, **your keys go back in time while the provider does not**. Reconcile with providers before accepting retries or starting workers.

Check, read-only:

```bash
psql "$DATABASE_URL" -XAtc "select name, setting, source from pg_settings where name in ('fsync','full_page_writes','synchronous_commit','synchronous_standby_names')"
psql "$DATABASE_URL" -XAtc "select setdatabase, setrole::regrole, setconfig from pg_db_role_setting"
psql "$DATABASE_URL" -XAtc "select oid::regclass from pg_class where relpersistence = 'u'"
psql "$DATABASE_URL" -XAtc "select application_name, state, sync_state, replay_lag from pg_stat_replication"
mongosh "$MONGODB_URI" --quiet --eval 'printjson(db.adminCommand({getDefaultRWConcern:1})); print(rs.conf().writeConcernMajorityJournalDefault); print(rs.conf().members.filter(m => m.arbiterOnly).length)'
redis-cli -u "$REDIS_URL" INFO persistence | grep -E 'aof_enabled|aof_last_write_status|rdb_last_bgsave_status'
redis-cli -u "$REDIS_URL" INFO memory | grep maxmemory_policy
```

Role and database settings override the server file; a connection pooler can keep session settings. `CONFIG GET appendfsync` may be denied on managed Redis: use the provider's page.

Files: temporary file in the same directory, write, `fsync`, close, `rename`, `fsync` the directory ([atomic-file.mjs](../assets/src/atomic-file.mjs)). Not on network file systems or object-storage mounts without checking their rename semantics; for object storage use conditional writes.
