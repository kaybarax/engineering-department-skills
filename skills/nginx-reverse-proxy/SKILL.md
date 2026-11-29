---
name: nginx-reverse-proxy
description: >-
  Configure a hardened NGINX reverse proxy with TLS 1.2/1.3 termination,
  WebSocket upgrade support, rate limiting, security headers, gzip/brotli
  compression, static caching, and upstream health checks.
---

# NGINX Reverse Proxy

## Purpose & When to Use

Use this skill when placing NGINX in front of one or more backend APIs, web frontends, or WebSocket services for local production-parity testing, container/VPS edge routing, or ingress gateway hardening. Covers TLS termination, rate limiting, keepalive upstream pools, security headers, CORS handling, and zero-downtime config reloads.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing configuration, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Edge Reverse Proxy / API Gateway Front-Door** — centralize TLS termination, request buffering, rate limiting, and host/path routing at the perimeter while keeping upstream application containers private on an internal network.
- **Recommended Design Patterns**:
  - **Proxy & Facade**: Present unified hostnames/paths (`/api/`, `/ws/`, `/`) over heterogeneous internal upstreams.
  - **Token Bucket / Leaky Bucket Rate Limiting**: Protect API and auth endpoints via `limit_req_zone` + `burst` + `nodelay`.
  - **Connection Pooling (`keepalive`)**: Reuse HTTP/1.1 upstream connections to eliminate TCP handshake overhead under load.
  - **Defense-in-Depth Headers**: Enforce HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `server_tokens off` at the edge.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: `nginx/nginx.conf` + `nginx/conf.d/*.conf` + optional `Dockerfile` or Compose service routing to one or more independent upstream services by hostname/container name.
  - **`monorepo` (Optional)**: Placed under `infra/nginx/` routing across multiple workspace services (`web`, `api`, `ws`, `docs`) on a shared Docker network.
- **Execution Mode**:
  - **`greenfield`**: Author modular `nginx.conf` (global tuning, logging, rate-limit zones, gzip) and `conf.d/` site configs (HTTP→HTTPS redirect, TLS, upstreams, WebSocket locations, health endpoints).
  - **`brownfield`**: Run a read-only audit of existing NGINX configs (`nginx -T`), checking for wildcard CORS, missing `proxy_http_version 1.1`, unconfigured `client_max_body_size`, exposed `server_tokens`, or weak TLS ciphers. Report findings and apply changes incrementally with `nginx -t` validation before reload.

## Handoff Contract

- **Consumes**: Upstream service addresses/ports (e.g., `api:3001`, `web:3000`), domain names, TLS certificate paths (or Let's Encrypt/Certbot paths), and WebSocket/SSE route paths.
- **Produces**: Modular `nginx.conf`, `conf.d/*.conf`, TLS snippet, rate-limit rules, health check endpoint (`/nginx-health`), and reload/validation commands.
- **Next Recommended Skills**: `self-managed-vps-cloud`, `docker-compose-local-stack`, `realtime-websockets-sse`, `kubernetes-deployment`.

## Prerequisites & Latest-Version Check

Before generating configs, **verify the latest stable versions and Mozilla SSL Configuration Generator guidelines on the web**:
- `nginx:<latest-stable>-alpine` (Docker Hub official image)
- Mozilla SSL Configuration Generator (Intermediate profile: TLS 1.2 + TLS 1.3 cipher suite)
- Certbot / ACME webroot challenge conventions if terminating Let's Encrypt directly

## Inputs to Confirm

1. Topology: `standalone` (`nginx/`) or `monorepo` (`infra/nginx/`)?
2. Upstream services and ports (e.g., API, Web, WebSocket/SSE)?
3. TLS mode: Local HTTP-only dev, self-signed local TLS, or production TLS (Certbot/mounted certs)?
4. Rate-limit tiers (e.g., `10r/s` API, `5r/m` auth/login, `30r/s` web) and max upload size (`client_max_body_size`)?

## Step-by-Step Procedure

### Greenfield Path

1. **Create base `nginx.conf`**:
   - Set `worker_processes auto;`, `worker_connections 1024;` (or higher for high concurrency), and `server_tokens off;`.
   - Configure structured JSON or combined `log_format` with `$request_time` and `$upstream_response_time`.
   - Enable `sendfile on`, `tcp_nopush on`, `tcp_nodelay on`, `keepalive_timeout 65`, and `client_max_body_size 10M`.
   - Configure `gzip on` (`gzip_vary on`, `gzip_min_length 1024`) for text/JSON/JS/CSS/SVG.
   - Define `map $http_upgrade $connection_upgrade` (`default upgrade; '' close;`) so HTTP/1.1 keepalive and WebSockets both work cleanly.
   - Define `limit_req_zone` zones (e.g., `api:10m rate=10r/s`, `auth:10m rate=5r/m`, `web:10m rate=30r/s`) and `limit_req_status 429;`.
2. **Define `upstream` blocks in `conf.d/upstreams.conf`**:
   - Configure `server <host>:<port> max_fails=3 fail_timeout=30s;` and `keepalive 32;`.
   - When using Docker DNS for dynamic container IPs, configure `resolver 127.0.0.11 valid=30s;` so NGINX re-resolves restarted containers without stale IPs.
3. **Author server blocks in `conf.d/default.conf`**:
   - **Port 80**: Serve `/.well-known/acme-challenge/` (if using Certbot) and `/nginx-health` (returns `200 ok`), and redirect all other production traffic `return 301 https://$host$request_uri;`.
   - **Port 443 (`ssl` + `http2 on;`)**:
     - Configure `ssl_protocols TLSv1.2 TLSv1.3;`, `ssl_session_cache shared:SSL:10m;`, `ssl_session_tickets off;`, and HSTS (`Strict-Transport-Security`).
     - Add security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`). Avoid overly broad `Access-Control-Allow-Origin: *` in production — delegate strict CORS to the API or whitelist explicit origins.
   - **API location (`/api/`)**: `proxy_pass`, `proxy_http_version 1.1`, `proxy_set_header Connection ""`, forward `Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`, and apply `limit_req zone=api burst=20 nodelay;`.
   - **WebSocket / SSE location (`/ws/`, `/socket.io/`)**: `proxy_http_version 1.1`, `proxy_set_header Upgrade $http_upgrade`, `proxy_set_header Connection $connection_upgrade`, `proxy_buffering off`, and `proxy_read_timeout 3600s;`.
   - **Static assets**: Set `expires 1y; add_header Cache-Control "public, immutable";` for fingerprinted assets.
   - **Health proxy (`/health`)**: `access_log off;` and proxy to upstream `/health/ready`.
4. **Add `.env.example` / template support**:
   - If domains or upstreams vary by environment, place templates under `nginx/templates/*.conf.template` (official NGINX Docker image auto-runs `envsubst` on `/etc/nginx/templates/`).

### Brownfield Path

1. **Read-only audit**: Inspect current `nginx.conf` and `conf.d/*.conf` (or run `nginx -T`).
2. **Conflict report**: Flag duplicate `server_name`, missing `proxy_http_version 1.1`, wildcard CORS in production, unbuffered SSE/WebSocket timeouts, or missing rate limits.
3. **Incremental hardening**:
   - Introduce `map $http_upgrade $connection_upgrade` and rate-limit zones without changing existing route paths.
   - Test with `nginx -t` before issuing zero-downtime `nginx -s reload`.

## Owned Files & Environment Contract

- **Owned Files**: `nginx/nginx.conf`, `nginx/conf.d/upstreams.conf`, `nginx/conf.d/default.conf` (or `nginx/templates/default.conf.template`), `nginx/snippets/tls-params.conf`, `nginx/snippets/security-headers.conf`.
- **Environment Contract (when using `envsubst` templates)**:
  ```dotenv
  APP_DOMAIN=example.com
  API_UPSTREAM=api:3001
  WEB_UPSTREAM=web:3000
  ```

## Verification & Smoke Tests

```bash
# Validate syntax inside official container (works without local nginx installed)
docker run --rm -v "$PWD/nginx/nginx.conf:/etc/nginx/nginx.conf:ro" \
  -v "$PWD/nginx/conf.d:/etc/nginx/conf.d:ro" \
  nginx:stable-alpine nginx -t

# Verify live proxy, headers, and rate-limit behavior
curl -fsS -I http://localhost/nginx-health
curl -fsS -I http://localhost/health
# Verify WebSocket upgrade headers (expect 101 Switching Protocols)
curl -i -N -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
  http://localhost/ws/
```

## Common Failure Modes & Rollback

- **502 Bad Gateway after container restart**: NGINX cached the old container IP at startup; add `resolver 127.0.0.11 valid=30s;` and use a variable in `proxy_pass`, or reload NGINX on deploy.
- **WebSockets drop after 60 seconds**: Default `proxy_read_timeout` is `60s`; raise to `3600s` on WS/SSE locations and disable `proxy_buffering`.
- **Trailing slash mismatch on `proxy_pass`**: `proxy_pass http://api_backend/;` strips `/api/`, whereas `proxy_pass http://api_backend;` preserves it — verify against API global prefix.
- **Rollback**: Revert `nginx/` config from git, validate with `nginx -t`, and run `nginx -s reload`.
