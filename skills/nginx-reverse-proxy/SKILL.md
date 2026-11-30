---
name: nginx-reverse-proxy
description: "Use when putting NGINX in front of a web app or API, or fixing its TLS, security headers, rate limits, WebSockets, static caching, 502s after a container restart, or failing nginx -t."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# NGINX Reverse Proxy

## Purpose & When to Use

A tested NGINX edge configuration: TLS, headers, rate limits, WebSockets, DNS-following upstreams. Choose NGINX when the project already uses it or needs its features. On a new single server, Caddy (`self-managed-vps-cloud`) renews certificates by itself. **One edge owns 80/443 per host**, recorded as `edge` in the manifest; if another is recorded, extend that one and say so; replacing it or adding a second needs a yes.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the edge already recorded in the manifest.

**Usually fits here:**

- **Reverse proxy as facade**: one hostname, several private upstreams.
- **Rate limiting** (NGINX's leaky bucket with burst) per client and route class.
- **Trust boundary**: forwarding and identity headers from clients are replaced here.
- **Tested configuration**: the rendered file is checked before every reload.

**Usually wrong here:**

- Business rules or authorization decisions in the proxy (services still need their own check); a second edge on 80/443; a retry of non-idempotent requests.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: production reloads, opening ports and HSTS.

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

- **standalone** (default): `nginx/` in the service or stack repository. **monorepo**: `infra/nginx/`.
- **greenfield**: copy the assets. **brownfield**: audit `nginx -T`, change one thing, test, reload.

## Handoff Contract

- **Consumes**: upstream hosts and ports, domain, certificate files, WebSocket paths, `edge` from the manifest.
- **Produces**: config, test stack, manifest entry `edge: nginx`.
- **Next Recommended Skills**: `dns-domain-cutover`, `realtime-websockets-sse`, `prometheus-metrics-alerting`.

## Prerequisites & Latest-Version Check

NGINX **1.29.3 or newer** (the tested image is `nginx:1.30.8-alpine`). Check with `nginx -v`; on an older server either upgrade or include the header snippet again in every `location` that uses `add_header`, and remove `add_header_inherit`. Compare [tls.conf](assets/nginx/snippets/tls.conf) with the Mozilla SSL Configuration Generator before production.

Compression is gzip. The official image has no brotli module; use brotli only with an image that contains it, and prove it with `nginx -V` or a `content-encoding: br` response.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Domain, upstreams, paths that need WebSockets or streaming.
2. Certificate source: mounted files, or an ACME client writing them (webroot `/var/www/acme`), and who renews and reloads.
3. Is a CDN or load balancer in front? Then the real client address needs `set_real_ip_from` for exactly its ranges; otherwise every client shares one rate limit.
4. Upload size, rate limits, HSTS age.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets/nginx](assets/nginx/nginx.conf) and [assets/test](assets/test/compose.yml) side by side. Add `test/certs/` to `.gitignore`.
2. Adjust routes in [default.conf.template](assets/nginx/templates/default.conf.template). `limit_req_zone` and upstream `zone` names share one namespace; keep them different.
3. Set variables in the container, as in the test Compose file: `NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1` fills the resolver, `NGINX_ENVSUBST_FILTER` stops envsubst from eating NGINX variables.
4. Update the expectations in [test-nginx.sh](scripts/test-nginx.sh) to the real routes and run it.
5. **Approval stop** before a production reload, opening 80/443, or raising `HSTS_MAX_AGE` (start 300; browsers keep a long value and it cannot be recalled). `includeSubDomains` and `preload` need a separate yes.

### Brownfield Path

```bash
nginx -v; nginx -t; nginx -T > nginx-before.txt
grep -nE 'add_header|proxy_pass|limit_req|server_name|ssl_protocols|resolver|Access-Control-Allow-Origin' nginx-before.txt
curl -sSI https://<host>/ ; curl -sSI https://<host>/<static-asset>
```

Check for: a `location` with its own `add_header` (it loses all server headers unless `add_header_inherit merge` is set); a `resolver` line expected to refresh an `upstream` (it does not without `resolve` and `zone` on the upstream); `X-Forwarded-For` appended from clients; wildcard CORS; `/metrics` public; more than one process on 443 (`ss -ltnp`). Change one group at a time: edit, `nginx -t` in the running environment, approval, reload, repeat the two `curl` calls and compare.

### Day to day

New route: edit the template, add a line to the test, run it, reload after approval. Certificates: `openssl x509 -enddate -noout -in fullchain.pem`; reload after renewal (`nginx -s reload`).

## Owned Files & Environment Contract

`nginx/nginx.conf`, `nginx/templates/*.template`, `nginx/snippets/*.conf`, `test/compose.yml`, `test/stub.ts`, `scripts/test-nginx.sh`. Variables: `APP_DOMAIN`, `API_UPSTREAM`, `WEB_UPSTREAM`, `REALTIME_UPSTREAM` (serves `/api/v1/realtime/`; no realtime service: set it to the API), `HSTS_MAX_AGE`. Health: `/health/live` answered by NGINX, `/health/ready` proxied.

## Verification & Smoke Tests

```bash
bash <skill-dir>/scripts/test-nginx.sh .        # folder holding nginx/ and test/
```

Starts the real config in a Compose network and checks `nginx -t`, redirects, headers on every route type including errors, hidden `/metrics`, stripped identity headers, HTTP/2, the WebSocket 101 on `/api/v1/realtime/ws`, the login rate limit and that `/me` and `/refresh` are not held to it, unknown hosts, TLS 1.1 refusal, and that a changed upstream address is followed without reload. A standalone `docker run nginx nginx -t` is not equivalent: names and rendered templates are missing.

After a deploy: `curl -sSI https://<host>/` and a static asset, both with `strict-transport-security`.

## Common Failure Modes & Rollback

- **502 after a container restart**: `resolve` + `zone` missing on the upstream, or DNS cached longer than `valid=`.
- **`shared memory zone ... already declared`**: rate-limit zone and upstream zone have the same name.
- **WebSocket drops after 60 s**: `proxy_read_timeout`.
- **Path lost or doubled**: `proxy_pass http://api/;` strips the matched prefix, `proxy_pass http://api;` keeps it.
- **Rollback**: restore the owned files from before the change, `nginx -t`, reload. HSTS already seen by browsers stays.
