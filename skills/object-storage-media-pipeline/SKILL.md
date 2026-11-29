---
name: object-storage-media-pipeline
description: >-
  Build a provider-agnostic S3-compatible object storage and media pipeline (MinIO on VPS,
  Cloudflare R2, AWS S3, DigitalOcean Spaces) with presigned URLs, MIME/size validation, and CDN delivery.
---

# Object Storage & Media Pipeline

## Purpose & When to Use

Use this skill to implement direct-to-object-storage uploads, secure downloads, media validation, and CDN delivery without vendor lock-in. It targets the S3 API standard so the exact same code runs against **MinIO / Garage on a VPS**, **Cloudflare R2**, **AWS S3**, **DigitalOcean Spaces**, or **Hetzner Object Storage** purely via environment configuration.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Hexagonal (Ports & Adapters) + Claim-Check Pattern** — keep large binary payloads off the API server and database by storing metadata in DB and streaming binaries directly between client and object storage via short-lived presigned URLs.
- **Recommended Design Patterns:**
  - **Adapter Pattern:** `ObjectStoragePort` interface backed by a single S3-compatible adapter (`@aws-sdk/client-s3`) parameterized by `endpoint`, `region`, and `forcePathStyle`.
  - **Valet Key Pattern:** Issue scoped, short-lived presigned `PUT` (upload) and `GET` (private download) URLs with strict `Content-Type` and `Content-Length` constraints.
  - **Two-Phase Upload Commit:** `POST /media/presign` (creates `pending` DB record + returns signed URL) → client uploads directly to bucket → `POST /media/confirm` (runs `HeadObject` + magic-byte/MIME/size check → marks `ready`).
  - **Async Post-Processing (Optional):** Enqueue thumbnail/WebP/AVIF transcoding or antivirus scanning to a background worker rather than blocking HTTP requests.

## Topology & Execution Mode

- **Standalone (Default):** Lives in `src/storage/` inside the API service (or as a dedicated `media-service` microservice with its own `Dockerfile`, `.env.example`, and `/health/ready`).
- **Monorepo (Optional):** Shared `packages/storage/` adapter consumed by API and media-processing workers.
- **Greenfield Mode:** Scaffolds `ObjectStoragePort`, S3-compatible client, presign/confirm endpoints, MIME/size validator, bucket CORS/lifecycle templates, and local MinIO Compose config.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing local-disk `multer` uploads, hardcoded S3 bucket logic, public ACLs, or unvalidated file paths). Report security and scalability gaps (e.g., path traversal, spoofed MIME headers, public-read buckets). Migrate incrementally via a Strangler adapter that writes new uploads to object storage while reading legacy assets from their existing store.

## Handoff Contract

- **Consumes:**
  - `S3_*` credentials/endpoint and optional `CDN_BASE_URL` from local MinIO or cloud provider.
  - Auth/tenant identity from API service to scope object keys (`tenants/<tenantId>/<uuid>.<ext>`).
- **Produces:**
  - `src/storage/storage.port.ts`, `src/storage/s3.adapter.ts`, `src/storage/validation.ts`, `src/storage/media.service.ts`, bucket CORS/lifecycle JSON templates, `.env.example`.
- **Next Recommended Skills:** `async-queue-workflow-service` (image/video transcoding), `nestjs-backend-service` / `bun-elysia-api-service`, `docker-compose-local-infra`, `cdn-reverse-proxy-vps`.

## Prerequisites & Latest-Version Check

Before installing packages or pinning images, **verify the latest stable versions on the web** (npm / Docker Hub):
- `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`
- `file-type` (magic-byte inspection), `sharp` (optional image resizing/EXIF stripping)
- Local S3 emulator: `minio/minio` (or `dxflrs/garage`)

## Inputs to Confirm

1. **Storage provider(s):** Local MinIO for dev + which target for staging/prod (MinIO on VPS, Cloudflare R2, AWS S3, DO Spaces, Hetzner)?
2. **Access model:** Public CDN-cached assets (avatars, product images), private presigned-GET assets (invoices, user docs), or both?
3. **Allowed media types & limits:** Exact MIME allowlist (e.g., `image/jpeg`, `image/png`, `image/webp`, `application/pdf`) and max file size (e.g., `10 MB`).
4. **Post-processing:** Do you need EXIF stripping, thumbnails/WebP conversion, or malware scanning?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Install S3 SDK & validation tools:** Install verified latest `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, and `file-type`.
2. **Define `ObjectStoragePort` & S3 adapter (`src/storage/s3.adapter.ts`):**
   - Configure `S3Client` from env: `S3_ENDPOINT`, `S3_REGION` (`auto` for R2, `us-east-1` for MinIO), `S3_FORCE_PATH_STYLE` (`true` for MinIO, `false` for virtual-host providers), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.
   - Never expose raw provider errors to end users; map to domain errors (`StorageUnavailableError`, `ObjectNotFoundError`).
3. **Implement strict key & MIME validation (`src/storage/validation.ts`):**
   - Never trust user filenames; generate opaque keys (`uploads/<tenantId>/<yyyy>/<mm>/<uuid>.<ext>`).
   - Enforce MIME allowlist and `maxBytes` at presign time AND verify actual object `ContentLength` + magic bytes (first 4100 bytes via ranged `GetObject`) on confirm.
   - Block SVG/HTML uploads on public CDN domains unless served with `Content-Security-Policy: sandbox` and `Content-Disposition: attachment` to prevent XSS.
4. **Implement two-phase presign & confirm flow (`src/storage/media.service.ts`):**
   - `createUploadUrl`: validate metadata → create `pending` record → sign `PutObjectCommand` (`expiresIn: 300`, exact `ContentType`, `ContentLength`, optional SHA-256 checksum).
   - `confirmUpload`: `HeadObjectCommand` → verify size & magic bytes → mark `ready` → optionally enqueue async thumbnail/EXIF-strip job.
   - `getDeliveryUrl`: return immutable CDN URL (`${CDN_BASE_URL}/${key}`) for public assets or short-lived presigned `GET` (`expiresIn: 300`) for private assets.
5. **Configure bucket policies & lifecycle:**
   - Keep buckets **private by default**; serve public assets through CDN Origin Access (Cloudflare R2 custom domain, CloudFront OAC, or Nginx/Caddy proxy in front of MinIO) with `Cache-Control: public, max-age=31536000, immutable` on content-addressed keys.
   - Add a lifecycle rule to abort incomplete multipart uploads after 1 day and expire unconfirmed `pending/` objects after 24 hours.
6. **Add readiness probe:** Run `HeadBucketCommand` with a 2s timeout on `/health/ready`.

### Path B: Brownfield

1. **Read-only audit:** Locate existing upload handlers, disk storage paths, hardcoded bucket URLs, and CORS configs.
2. **Report findings:** Flag public-write buckets, missing size/magic-byte checks, and local-disk persistence that breaks horizontal scaling.
3. **Strangler migration:** Wrap existing storage behind `ObjectStoragePort`, route all new uploads through presigned URLs, and optionally run a background backfill script to copy legacy local/old-bucket files into the target bucket.

## Owned Files & Environment Contract

- **Owned files:** `src/storage/storage.port.ts`, `src/storage/s3.adapter.ts`, `src/storage/validation.ts`, `src/storage/media.service.ts`, `infra/storage/cors.json`, `infra/storage/lifecycle.json`, `.env.example`.
- **Environment variables:**
  - `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`
  - `CDN_BASE_URL` (optional public delivery domain)
  - `MEDIA_MAX_UPLOAD_BYTES` (default `10485760`), `MEDIA_PRESIGN_TTL_SEC` (default `300`)

## Verification & Smoke Tests

```bash
# 1. Verify bucket reachability (MinIO / R2 / S3)
aws --endpoint-url "$S3_ENDPOINT" s3 ls "s3://$S3_BUCKET"

# 2. End-to-end presign -> PUT -> confirm smoke test
PRESIGN=$(curl -s -X POST http://localhost:3001/media/presign \
  -H "Content-Type: application/json" \
  -d '{"mimeType":"image/png","sizeBytes":1024}')
UPLOAD_URL=$(echo "$PRESIGN" | jq -r '.uploadUrl')
curl -sf -X PUT "$UPLOAD_URL" -H "Content-Type: image/png" --data-binary @test-fixture.png

# 3. Verify invalid MIME/oversized upload is rejected with HTTP 400/413
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:3001/media/presign \
  -H "Content-Type: application/json" \
  -d '{"mimeType":"text/html","sizeBytes":1024}'
```

## Common Failure Modes & Rollback

- **CORS preflight failures on browser `PUT`:** Bucket CORS must allow the exact frontend origin, `PUT`/`GET`/`HEAD` methods, and `Content-Type` header.
- **SignatureDoesNotMatch on MinIO / R2:** Ensure `S3_FORCE_PATH_STYLE=true` for MinIO, `S3_REGION=auto` for R2, and that client `Content-Type` matches the signed header byte-for-byte.
- **Orphaned uploads:** Enforce the 24h lifecycle rule on unconfirmed prefixes and a scheduled cleanup job for `pending` DB records.
- **Rollback:** Keep `ObjectStoragePort` dual-read capable during migrations so switching `S3_ENDPOINT`/`S3_BUCKET` back to the prior provider restores reads immediately.
