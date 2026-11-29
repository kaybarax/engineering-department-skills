---
name: self-managed-vps-cloud
description: >-
  Provision a provider-agnostic, hardened Linux VPS baseline (Ubuntu/Debian)
  with Docker Compose, automatic TLS via Caddy or Traefik, private Docker
  networks, zero public database ports, UFW firewall, fail2ban, and automated
  backups for Hetzner, DigitalOcean, Linode, Vultr, or bare-metal servers.
---

# Self-Managed VPS Cloud Baseline

## Purpose & When to Use

Use this skill when deploying standalone services or a full microservice stack onto a self-managed Linux VPS (Hetzner Cloud, DigitalOcean Droplets, Linode/Akamai, Vultr, OVH, or bare-metal) without cloud lock-in or managed Kubernetes overhead. Delivers a repeatable, security-hardened host baseline with automatic Let's Encrypt TLS, private internal networking, automated backups, and zero-downtime container updates.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing host or Compose configs, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Hardened Single-Node / Multi-Node Edge-Terminated Container Host** — expose only ports `80`/`443` (and hardened SSH) to the internet; terminate TLS automatically at the reverse proxy (Caddy or Traefik) and keep all application containers and databases on isolated internal Docker networks with **zero public database ports**.
- **Recommended Design Patterns**:
  - **Defense-in-Depth Perimeter**: Combine cloud firewall + host `UFW` + SSH key-only auth + `fail2ban` + Docker `internal: true` data networks.
  - **Automatic ACME Edge Proxy**: Use Caddy (simplest `Caddyfile`) or Traefik (label-driven service discovery) for zero-touch HTTPS certificates and renewals.
  - **Immutable Release & Rollback**: Deploy versioned images (`<registry>/<service>:<sha>`) via `docker compose pull && docker compose up -d --remove-orphans`, preserving the previous image tag for instant rollback.
  - **3-2-1 Automated Off-Site Backups**: Schedule compressed DB dumps encrypted and shipped to S3-compatible object storage (Backblaze B2, Cloudflare R2, Hetzner Object Storage, or S3) via `restic` or `rclone`.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: `infra/vps/` inside a service repo (or a dedicated `vps-stack` repo) deploying one or more independent container images pulled from GHCR/Docker Hub.
  - **`monorepo` (Optional)**: Placed under `infra/vps/` deploying all workspace services on one or more VPS nodes via Docker Compose.
- **Execution Mode**:
  - **`greenfield`**: Generate cloud-init / bootstrap hardening script (`bootstrap-vps.sh`), `docker-compose.prod.yml`, `Caddyfile` (or `traefik.yml`), backup script/systemd timer, and SSH deploy workflow.
  - **`brownfield`**: Run a read-only SSH audit (`ufw status`, `ss -tulpn`, `docker ps`, `/etc/ssh/sshd_config`). Report exposed DB ports (`5432`, `27017`, `6379`), root SSH password login, or missing backups; harden incrementally without locking out active SSH sessions.

## Handoff Contract

- **Consumes**: VPS IP/hostname, domain name(s) + DNS A/AAAA records, container image URIs, service ports & `/health/ready` paths, and off-site backup bucket credentials.
- **Produces**: `infra/vps/bootstrap-vps.sh` (or `cloud-init.yaml`), `infra/vps/docker-compose.prod.yml`, `infra/vps/Caddyfile` (or Traefik config), `infra/vps/backup.sh`, `infra/vps/deploy.sh`, and `.env.prod.example`.
- **Next Recommended Skills**: `nginx-reverse-proxy`, `terraform-terragrunt-iac`, `ci-cd-github-actions`, `docker-compose-local-stack`.

## Prerequisites & Latest-Version Check

Before generating scripts or configs, **verify the latest stable versions on the web**:
- Ubuntu LTS (24.04) or Debian Stable (12) official Docker CE repository install instructions
- `caddy:<latest>-alpine` (or `traefik:<latest>`) official Docker image tags
- `restic` / `rclone` latest stable versions for encrypted off-site backups

## Inputs to Confirm

1. Provider & OS (e.g., Hetzner / DigitalOcean / bare-metal running Ubuntu 24.04 or Debian 12)?
2. Edge proxy preference: **Caddy** (default, minimal config, automatic HTTPS) or **Traefik** (label-driven)?
3. Domains to route (e.g., `app.example.com`, `api.example.com`) and services/images to deploy?
4. Off-site backup target (S3, Cloudflare R2, Backblaze B2, Hetzner Storage Box)?

## Step-by-Step Procedure

### Greenfield Path

1. **Author idempotent host hardening script (`infra/vps/bootstrap-vps.sh` or `cloud-init.yaml`)**:
   - Create non-root `deploy` user with `sudo` and copy authorized SSH public keys.
   - Harden `/etc/ssh/sshd_config.d/99-hardening.conf`: `PermitRootLogin no`, `PasswordAuthentication no`, `PubkeyAuthentication yes` (always verify `deploy` SSH access **before** closing root session).
   - Configure `ufw`: `default deny incoming`, `default allow outgoing`, allow SSH (`22/tcp` or custom port), `80/tcp`, and `443/tcp` (and `443/udp` for HTTP/3).
   - Install and enable `fail2ban` (SSH jail) and `unattended-upgrades` for automatic security patches.
   - Install official Docker Engine + Compose v2 plugin and add `deploy` user to `docker` group.
   - Configure Docker log rotation (`/etc/docker/daemon.json` with `max-size: "10m"`, `max-file: "5"`) so logs never fill the disk.
2. **Author `infra/vps/docker-compose.prod.yml`**:
   - Define two networks: `edge` (bridge, connects proxy + app containers) and `internal` (`internal: true`, connects app containers + databases/Redis — **no host `ports:` on DB/Redis**).
   - Add `caddy` service exposing only `80:80`, `443:443`, `443:443/udp`, mounting `./Caddyfile:/etc/caddy/Caddyfile:ro` and persistent `caddy_data`/`caddy_config` volumes.
   - Add application service(s) with `restart: unless-stopped`, `env_file: .env.prod`, `healthcheck`, memory/CPU `deploy.resources.limits`, and `depends_on: { condition: service_healthy }`.
   - Add stateful services (Postgres/MongoDB/Redis) attached **only** to `internal` network with named volumes and healthchecks.
3. **Author `infra/vps/Caddyfile`**:
   - Configure automatic HTTPS for each domain (`api.example.com`, `app.example.com`), security headers (`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`), `encode zstd gzip`, and `reverse_proxy api:3001` with `health_uri /health/ready`.
4. **Add deploy & backup automation**:
   - `infra/vps/deploy.sh`: Pulls pinned image tag, runs pre-deploy DB migration if needed, executes `docker compose -f docker-compose.prod.yml up -d --remove-orphans`, polls `/health/ready`, and rolls back to previous tag on failure.
   - `infra/vps/backup.sh` + systemd timer (daily): Runs `pg_dump` / `mongodump`, encrypts and uploads via `restic` or `rclone`, and prunes old snapshots per retention policy (e.g., 7 daily, 4 weekly, 6 monthly).

### Brownfield Path

1. **Read-only audit**: Inspect open ports (`ss -tulpn`), firewall (`ufw status verbose`), Docker networks/published ports (`docker ps --format '{{.Names}} {{.Ports}}'`), and disk usage (`df -h`).
2. **Conflict report**: Flag publicly bound DB ports (`0.0.0.0:5432` / `27017` / `6379`), missing Docker log limits, root SSH login, or missing off-site backups. Note that Docker manipulates `iptables` directly — never bind DB ports to `0.0.0.0`; remove `ports:` or bind strictly to `127.0.0.1` if SSH-tunnel access is required.
3. **Incremental hardening**:
   - Enable `unattended-upgrades`, `fail2ban`, and Docker log rotation first.
   - Move databases onto an `internal: true` network and remove public port bindings during a planned window.
   - Cut over TLS to Caddy/Traefik after verifying DNS propagation.

## Owned Files & Environment Contract

- **Owned Files**: `infra/vps/bootstrap-vps.sh`, `infra/vps/docker-compose.prod.yml`, `infra/vps/Caddyfile`, `infra/vps/deploy.sh`, `infra/vps/backup.sh`, `infra/vps/.env.prod.example`.
- **Environment Contract (`infra/vps/.env.prod.example`)**:
  ```dotenv
  APP_IMAGE=ghcr.io/org/service:latest
  APP_DOMAIN=app.example.com
  API_DOMAIN=api.example.com
  DATABASE_URL=postgresql://app:change-me@postgres:5432/app
  REDIS_URL=redis://redis:6379
  RESTIC_REPOSITORY=s3:https://s3.example.com/backups
  RESTIC_PASSWORD=change-me
  ```

## Verification & Smoke Tests

```bash
# Validate Compose & Caddyfile syntax locally
docker compose -f infra/vps/docker-compose.prod.yml config --quiet
docker run --rm -v "$PWD/infra/vps/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile

# On the VPS: verify firewall, closed DB ports, TLS, and health probes
sudo ufw status numbered
ss -tulpn | grep -E ':(5432|27017|6379)' && echo "ERROR: DB port exposed!" || echo "OK: No public DB ports"
curl -fsS -I https://api.example.com/health/ready
```

## Common Failure Modes & Rollback

- **Docker bypasses UFW for published ports**: Docker writes directly to `DOCKER-USER`/`NAT` iptables chains. Never rely solely on UFW to hide a published DB port — omit `ports:` entirely (use `internal: true` network) or bind to `127.0.0.1:<port>:<port>`.
- **Locked out of SSH after hardening**: Always test `ssh deploy@<ip>` in a second terminal before exiting the root session or restarting `sshd`.
- **Let's Encrypt rate limit hit**: Use Caddy's staging ACME endpoint (`acme_ca https://acme-staging-v02.api.letsencrypt.org/directory`) while testing DNS.
- **Rollback**: Re-deploy the previous immutable image tag (`APP_IMAGE=<registry>/<service>:<prev-sha> docker compose -f docker-compose.prod.yml up -d`) and verify `/health/ready`.
