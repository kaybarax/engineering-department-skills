---
name: self-managed-vps-cloud
description: "Use when setting up, hardening or deploying to your own server or VPS (Hetzner, DigitalOcean, Linode, bare metal): SSH, firewall, Docker, HTTPS, backups, or being afraid of locking yourself out."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Self-Managed VPS

## Purpose & When to Use

One or a few Ubuntu or Debian servers running containers behind Caddy: hardened without lockout, deployed by digest, backed up off-site. Trade-off: one machine is one failure domain, and patching is your job.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the server's existing edge, firewall rules and compose stack.

**Usually fits here:**

- **Defence in depth**: provider firewall, host firewall, key-only SSH, private data network, loopback by default for published ports.
- **Commit-confirm**: access changes undo themselves unless confirmed from a new session.
- **Immutable artefact**: image by digest, previous digest kept for rollback.
- **Health-gated release with automatic rollback**: an unhealthy release is replaced by the previous one.

**Usually wrong here:**

- Kubernetes on one machine (control plane cost, same failure domain); hand edits on the server (lost on rebuild); a single access change without a tested recovery path.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: server creation, firewall and SSH changes, deploys and volume deletion.

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before any action that is destructive, costly, public, aimed at a shared or production system, moves money, weakens security, or cannot be undone, and at every stop this skill names. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Choose deliberately and say why.** Before designing or changing code, consult `software-engineering-architecture-patterns` and `software-engineering-principles`, and look for existing code to reuse. About to write a third copy of the same logic: extract it and reuse it instead. The final reply of every task that changed something contains this line, with real names:
   `Why this path: <architecture or pattern> + <principle>, because <reason>; reuses <what>; assumes <what>`
   "No pattern needed, because ..." is valid. Order: correct and safe, then simplest (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## Topology & Execution Mode

- **standalone** (default) and **monorepo**: `infra/vps/` with one Compose stack.
- **greenfield**: new server. **brownfield**: `audit` first; keep the existing edge and paths.
- **Edge**: Caddy owns 80/443 here. If the manifest already records another edge (`nginx-reverse-proxy`, Traefik), keep that one and drop the `edge` service.

## Handoff Contract

- **Consumes**: server address, domain, image digest from `deployable-service-contract`, backup target.
- **Produces**: `infra/vps/*`, hardened host, verification output, manifest entries (`edge`, ports, digest).
- **Next Recommended Skills**: `dns-domain-cutover`, `backup-restore-disaster-recovery`, `prometheus-metrics-alerting`, `cost-budget-alerts`.

## Prerequisites & Latest-Version Check

Ubuntu 22.04+ or Debian 12+; an SSH key held by a person; the pinned images in the Compose file re-checked. Three host facts this skill is built around:

- **Ubuntu 22.10+ starts sshd from `ssh.socket`.** The listening port is generated from `sshd_config` on `daemon-reload`. Changing `Port` and reloading `ssh.service` does nothing; closing 22 then locks you out. Several quick restarts also trip systemd's start limit and leave no sshd.
- **sshd keeps the first value it reads.** cloud-init writes `50-cloud-init.conf`, so a `99-` file loses. The script uses `00-`.
- **Docker publishes ports past UFW.** Do not publish databases. The script also makes unaddressed ports bind to loopback.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Provider, OS, address, and the **recovery path**: web console or rescue mode, tested, with a working login. No recovery path, no access changes.
2. Operator's public key and fixed address, if any. 3. Domain and images. 4. Backup storage and where the second copy of the backup password lives. 5. Expected monthly cost.

## Step-by-Step Procedure

### Greenfield Path

1. **Approval stop**: creating a server costs money. State size, region, price with source.
2. **Provider firewall** with IaC, same inputs for both: [hetzner](assets/firewall/hetzner/main.tf), [digitalocean](assets/firewall/digitalocean/main.tf). Check that your current address is in `ssh_source_cidrs`. **Approval stop** before apply; test a new SSH session right after. Other providers: same variables, their resource. Hetzner firewalls do not filter private networks and only cover servers that match the label.
3. Copy [bootstrap-vps.sh](scripts/bootstrap-vps.sh) to the server (`/usr/local/sbin/`, mode 755), keep that session open, then one step at a time:
   ```bash
   bootstrap-vps.sh audit
   DEPLOY_PUBKEY="ssh-ed25519 ..." bootstrap-vps.sh prepare    # then test: ssh deploy@<host> sudo -n true
   bootstrap-vps.sh firewall     # from a NEW terminal: ssh deploy@<host> sudo /usr/local/sbin/bootstrap-vps.sh confirm
   bootstrap-vps.sh ssh          # same confirm
   ```
   **Approval stop** before `prepare`, `firewall` and `ssh`, each. Unconfirmed changes undo themselves after 10 minutes; the timer is a unit file, so it survives a reboot and then starts again. Say plainly: the `deploy` key is root-equivalent (passwordless sudo and the docker group). A CI key needs its own user limited to a forced command (step 6).
   fail2ban is optional: with key-only login it mainly reduces log noise, and it can ban the operator.
4. Changing the SSH port is usually not worth it. If asked: open the new port in the provider firewall (list both), `add-port <n>`, confirm through the new port, then from a session on it `drop-port 22`, confirm, and only then remove 22 from the provider firewall.
5. **Stack**: copy [assets/stack](assets/stack/docker-compose.prod.yml) and [deploy.sh](scripts/deploy.sh) to the server. A person writes `stack.env`, `app.env` and `secrets/postgres_password` there (mode 600; a hardened image may need its numeric user as owner). `STACK_NAME` in `stack.env` is required and unique per server, because Compose removes containers of the same name that are not in the file; an existing stack keeps its name (`docker compose ls`), otherwise it starts with empty volumes. Set the app port to the image's. Leave `ACME_CA` blank (staging certificates) until DNS is proven with `dns-domain-cutover`, then the production directory.
6. **Deploy** (**approval stop**: show server and digest): `DEPLOY_APPROVED=sha256:... ./deploy.sh ghcr.io/org/service@sha256:...`. An unhealthy release is replaced by the previous one automatically. Migrations run separately (`database-migration-safety`).
   From GitHub: [deploy-vps.yml](assets/deploy-vps.yml) goes through the shared gate (`release-gate.yml` and its files from `deployable-service-contract`). Install [ci-forced-command.sh](scripts/ci-forced-command.sh) as its header says: the CI key can deploy a digest of one repository and nothing else. A person sets `VPS_SSH_KEY` (environment secret), `VPS_HOST`, `VPS_KNOWN_HOSTS` (checked host key) and `APP_URL`. Not verified on GitHub or over a real SSH forced command; the command filter was tested locally.
7. **Backups**: [backup.sh](scripts/backup.sh) as `/usr/local/sbin/vps-backup`, [systemd units](assets/systemd/vps-backup.timer), restic from the distribution or its releases page. The password must be on the server to run, so keep a second copy elsewhere and use append-only storage credentials; otherwise whoever takes the server can erase the backups. Run one backup and **restore it into a scratch database** before calling it done.
8. `sudo verify-vps.sh`, then raise `HSTS_MAX_AGE` after approval.

### Brownfield Path

```bash
ssh <host> 'sudo bash -s audit' < <skill-dir>/scripts/bootstrap-vps.sh
ssh <host> 'sudo bash -s' < <skill-dir>/scripts/verify-vps.sh
ssh <host> 'sudo docker ps --format "{{.Names}} {{.Image}} {{.Ports}}"; sudo docker volume ls; systemctl list-timers --no-pager | head'
```

`audit` writes only its own helper under `/var/lib/vps-bootstrap`. Order: working backup and tested restore, log rotation and updates, exposed database ports, SSH, firewall. Moving a published database to the private network breaks whoever connects from outside: list connections (`ss -tn`), **approval stop**, planned window. Existing `daemon.json` is never overwritten; merge by hand, since restarting Docker interrupts containers without live-restore. UFW already active: add single rules instead of the `firewall` step.

### Day to day

Deploy: step 6. Roll back: `DEPLOY_APPROVED=rollback ./deploy.sh --rollback`. Weekly: `verify-vps.sh`. Reboot for kernel updates in a window, after a backup. Disk full: `docker system df` first; `docker volume prune` deletes data and needs approval.

## Owned Files & Environment Contract

Repository: `infra/vps/{docker-compose.prod.yml,Caddyfile,stack.env.example,deploy.sh}`, `.github/workflows/deploy-vps.yml`, `infra/terraform/modules/*-firewall`. Server: `/etc/ssh/sshd_config.d/00-vps-*.conf`, `/etc/sudoers.d/90-vps-deploy`, `/etc/docker/daemon.json` (only if absent), `/var/lib/vps-bootstrap`, `/usr/local/sbin/{bootstrap-vps.sh,vps-backup,vps-ci-deploy}`, `/etc/vps-backup.env` (mode 600). Variables: `STACK_NAME`, `APP_DOMAIN`, `ACME_EMAIL`, `ACME_CA`, `HSTS_MAX_AGE`, `RESTIC_REPOSITORY`, `RESTIC_PASSWORD_FILE`, `STACK_DIR`.

## Verification & Smoke Tests

```bash
docker compose -f docker-compose.prod.yml --env-file stack.env --env-file release.env config --quiet   # on the server, in the stack folder
sudo verify-vps.sh 22 80 443                 # on the server
tofu -chdir=<firewall module> test           # no account contacted
nmap -Pn -p 22,80,443,5432,6379,27017 <host> # from outside; only the first three open
```

## Common Failure Modes & Rollback

- **Cannot open a new session**: do nothing for 10 minutes, the change reverts. Keep the old session open. After that, use the provider console.
- **`confirm` refuses**: it was run from an old session or as root. That refusal is the safety check.
- **Deploy restored the old release**: read the printed log lines. Old code may not work with a new schema; check before retrying.
- **Certificate rate limit**: switch `ACME_CA` back to staging, fix DNS, try again later.
- **Rollback**: `bootstrap-vps.sh revert` for a pending change; remove the two `00-vps-*.conf` files and run `/var/lib/vps-bootstrap/restart-ssh.sh` for a confirmed one (approval, old session open). Never delete `postgres_data`.
