---
name: object-storage-media-pipeline
description: "Use when adding file or image uploads, presigned URLs, an S3, R2 or Garage bucket, upload size and type validation, bucket CORS or lifecycle rules, or CDN media delivery."
license: Apache-2.0
metadata:
  department: data-databases-workers
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Object Storage & Media Pipeline

## Purpose & When to Use

Direct-to-storage uploads with validation, private downloads and CDN delivery on any S3-compatible store.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Hexagonal** port with an **Adapter** over the S3 API: any compatible store plugs in.
- **Valet Key** (presigned URLs, least privilege) and **Claim Check** (metadata in the database, bytes in the bucket).
- **State** with two phases by prefix: the client writes `pending/<tenant>/<id>`; the server validates and copies to `media/<tenant>/<id>.<ext>` (private, the default, `Cache-Control: private, no-store`) or `public/…` (cacheable, only when the pending row says `visibility: public`). The client never has a write URL for either, and lifecycle expiry matches `pending/` only. Trade-off: one extra copy per upload.
- **Fail closed, parse at the boundary**: nothing is usable until confirm passes.

**Usually wrong here:** streaming uploads through the API (memory and timeouts, no gain); user file names as keys; a media microservice before a requirement names one.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, and continue. Working rule 3, `agent-working-agreement` Approval and every stop named in this skill still need a yes first.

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

Standalone (default): `src/storage/` in the API, or a media service on port 3015. Monorepo: `packages/storage/`.

## Handoff Contract

- **Consumes:** `S3_*`, verified `tenant_id` claim, a media table.
- **Produces:** `src/storage/s3-media-store.mjs` and its test, `infra/storage/{cors,lifecycle}.json`, `scripts/bucket-config.sh`.
- **Next Recommended Skills:** `async-queue-workflow-service` (resizing, malware scanning), `nestjs-api-bootstrap`, `docker-compose-local-stack`, `security-hardening-jwt-auth`.

## Prerequisites & Latest-Version Check

Pin `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` and `file-type`. Checked with SDK 3.1179.0, file-type 22.3.0 and Garage v2.6.0.

Local store: [Garage](https://garagehq.deuxfleurs.fr) with [garage.toml](assets/garage.toml). MinIO's community repository was archived in 2026 and no longer publishes images, so do not choose it for new work; plan a move for existing installations.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Provider, region, and whether assets are public, private or both.
2. Allowed types and maximum size. Malware scanning? EXIF removal (photos carry location)?
3. Retention and deletion rules, and who may delete.

**Stop and get a yes** before: creating a bucket or CDN (cost), making anything public, applying CORS or lifecycle (both replace the whole configuration, and lifecycle deletes objects for good), deleting or bulk-copying objects.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [s3-media-store.mjs](assets/s3-media-store.mjs), [its test](assets/s3-media-store.int.test.mjs) and [lifecycle.json](assets/lifecycle.json) to `src/storage/` (the test compares the file with the live rule), [cors.json](assets/cors.json) and `lifecycle.json` to `infra/storage/`, and [bucket-config.sh](scripts/bucket-config.sh) to `scripts/`.
2. Edit the allowed types and `cors.json` origins. SVG and HTML stay out.
3. Show the current bucket configuration, then apply with approval:
   ```bash
   scripts/bucket-config.sh infra/storage           # read-only; maps S3_* to the AWS_* names the CLI reads
   scripts/bucket-config.sh infra/storage --apply
   ```
4. Routes, all authenticated, tenant taken from the token and never from the body:
   - `POST /api/v1/media/presign` → insert a `pending` row, return `{uploadId, uploadUrl, headers}`; 400 for type or tenant, 413 for size.
   - `POST /api/v1/media/confirm` `{uploadId}` → load the row for this tenant, call `confirmUpload` with the row's type, size and visibility (decided by the server, never by the confirm request), mark `ready`; 404 not uploaded, 422 mismatch. **Mandatory:** nothing is usable until it passes.
   - `GET /api/v1/media/:id` → owner check, then `downloadUrl`.
5. Storage credentials: object get, put and delete on `pending/*`, `media/*` and `public/*` only. Buckets stay private; serve public assets through a CDN origin identity that can read `public/*` and nothing else.
6. Readiness: `isReady()`. A daily job deletes `pending` rows older than two days. Lifecycle days round up to the next midnight UTC, so a one-day rule takes one to two days.

### Brownfield Path

1. Discover, read-only:
   ```bash
   git grep -nE 'multer|formidable|PutObject|getSignedUrl|createPresigned|originalname|public-read|ACL:' -- ':!*.lock'
   scripts/bucket-config.sh infra/storage
   ```
2. Report: private objects with `Cache-Control: public` (rewrite the metadata with approval, then purge the CDN), user filenames in keys, no size or content check, public ACLs, local-disk storage, wildcard CORS, lifecycle prefixes that match no keys or match confirmed media.
3. Send new uploads through the two-phase flow and keep reading old keys. Back-fill later with a resumable copy that compares size and checksum; delete originals only with approval.

## Owned Files & Environment Contract

`src/storage/*`, `infra/storage/*`, `scripts/bucket-config.sh`. Variables: `S3_ENDPOINT` (empty for AWS), `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, `CDN_BASE_URL`, `MEDIA_MAX_UPLOAD_BYTES`, `MEDIA_PRESIGN_TTL_SEC`.

## Verification & Smoke Tests

```bash
node --test src/storage/s3-media-store.int.test.mjs   # 12 tests against a disposable bucket configured as above
```

It covers upload to download, wrong size, wrong content, wrong content-type, another tenant, the swap protection, cache headers, lifecycle prefix and CORS. Run it against the real provider's test bucket too: providers differ. Then over HTTP with a test user's token and a real PNG:

```bash
( set -euo pipefail
size=$(wc -c < fixture.png | tr -d ' ')
post() { curl -sS --fail-with-body -X POST "$API_BASE_URL/api/v1/media/$1" -H "authorization: Bearer $TEST_TOKEN" -H 'content-type: application/json' -d "$2"; }
p=$(post presign "{\"mimeType\":\"image/png\",\"sizeBytes\":$size}")
curl -sS --fail -X PUT "$(jq -er .uploadUrl <<<"$p")" -H 'content-type: image/png' --data-binary @fixture.png
post confirm "{\"uploadId\":\"$(jq -er .uploadId <<<"$p")\"}" | jq -e '.status == "ready"'
code=0; post presign '{"mimeType":"text/html","sizeBytes":10}' || code=$?; test "$code" -eq 22    # must be refused
); echo "exit $?"
```

## Common Failure Modes & Rollback

- **Signed size is not the control.** SDK v3 signs `content-length`, and Garage returned 403 for a larger body, but do not rely on every provider doing so; the confirm check is the control. `content-type` is signed only through `signableHeaders`. R2 does not support presigned POST policies.
- **Upload fails with a checksum error:** keep `requestChecksumCalculation: 'WHEN_REQUIRED'`.
- **SignatureDoesNotMatch:** path style for Garage, region `auto` for R2, and the exact signed `content-type`.
- **Provider ignores `CopySourceIfMatch`:** the test fails. Do not use that provider without another swap protection, such as validating the copied object.
- **Rollback:** disable presign, keep reads, revert the owned files. Reapply the saved CORS and lifecycle output from step 3. Expired objects cannot be recovered unless the bucket is versioned.
