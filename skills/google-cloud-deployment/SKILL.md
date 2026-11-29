---
name: google-cloud-deployment
description: >-
  Deploy containerized services, APIs, gateways, and background jobs to Google
  Cloud Run using keyless GitHub Actions Workload Identity Federation (WIF),
  Artifact Registry immutable images, Secret Manager, canary traffic splitting,
  and instant revision rollbacks.
---

# Google Cloud Deployment

## Purpose & When to Use

Use this skill when deploying containerized web apps, REST/GraphQL APIs, gateways, or scheduled/background workers to **Google Cloud Run** (Services & Jobs) with **Artifact Registry**, **Secret Manager**, and **Workload Identity Federation (WIF)**—with zero static JSON service-account keys.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring configs or workflows, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Immutable Serverless Container Deployment with Revision-Based Traffic Routing** — build immutable SHA-tagged images into Artifact Registry, inject runtime secrets via least-privilege IAM, and promote/rollback Cloud Run revisions without rebuilding.
- **Recommended Design Patterns**:
  - **Keyless Federated Identity (OIDC / WIF)**: Exchange short-lived GitHub OIDC tokens for scoped GCP credentials; prohibit static JSON keys.
  - **Immutable Artifact Tagging**: Tag images with `${{ github.sha }}` (never mutable `:latest` in production) and gate promotion on Container Analysis vulnerability scans.
  - **Canary / Blue-Green Traffic Splitting**: Deploy new revisions with `--no-traffic` or partial percentage weight, run smoke tests on the revision tag URL, then shift 100% traffic.
  - **Health Probe Separation**: Expose `/health/live` (startup/liveness) and `/health/ready` (readiness) on the container port (`PORT`, default `8080`).

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Single service repo (`Dockerfile`, `cloudrun.service.yaml` optional, `.github/workflows/deploy-gcp-cloudrun.yml`).
  - **`monorepo` (Optional)**: Path-filtered per-service workflow targeting `apps/<service>/Dockerfile` and `service: <service-name>`.
- **Execution Mode**:
  - **`greenfield`**: Configure WIF setup instructions, multi-stage `Dockerfile` honoring `PORT`, `.github/workflows/deploy-gcp-cloudrun.yml`, and manual rollback workflow.
  - **`brownfield`**: Audit existing GCP workflows for static `GCP_SA_KEY` JSON secrets, `:latest` tags, overly broad `roles/owner`/`roles/editor` IAM bindings, or plaintext env secrets; migrate to WIF + Secret Manager incrementally.

## Handoff Contract

- **Consumes**: Service `Dockerfile`, `/health/ready` endpoint, GCP Project ID, region, Artifact Registry repo, WIF provider & deploy SA, and Secret Manager secret names.
- **Produces**: `.github/workflows/deploy-gcp-cloudrun.yml`, `.github/workflows/rollback-gcp-cloudrun.yml`, optional declarative `service.yaml`, and WIF/IAM bootstrap commands.
- **Next Recommended Skills**: `terraform-terragrunt-iac`, `env-secrets-management`, `opentelemetry-jaeger-tracing`, `prometheus-metrics-alerting`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (Google Cloud Docs / GitHub Actions):
- `google-github-actions/auth` (e.g., `@v3`), `google-github-actions/setup-gcloud`, and `google-github-actions/deploy-cloudrun` (e.g., `@v3`)
- Current `gcloud` CLI flags for Cloud Run Gen2, startup/liveness probes, and Secret Manager mounts

## Inputs to Confirm

1. Workload type: HTTP Cloud Run **Service** (API/gateway/web) or Cloud Run **Job** (worker/migration)?
2. Topology: `standalone` or `monorepo` (`apps/<service>`)?
3. GCP Project ID, region (e.g., `us-central1`, `europe-west1`), and Artifact Registry repo name?
4. Rollout strategy: direct 100% zero-downtime cutover or canary tag + smoke test before traffic shift?
5. Runtime secrets to mount from Google Secret Manager (`DATABASE_URL`, `JWT_SECRET`, etc.)?

## Step-by-Step Procedure

### Greenfield Path

1. **Bootstrap Keyless Workload Identity Federation (WIF)** (one-time via Terraform or `gcloud`):
   - Create a Workload Identity Pool & GitHub OIDC Provider with a strict `--attribute-condition`:
     ```bash
     assertion.repository == 'ORG/REPO' && assertion.ref == 'refs/heads/main'
     ```
   - Grant the **deploy service account** only `roles/artifactregistry.writer`, `roles/run.developer`, and `roles/iam.serviceAccountUser` on the dedicated **runtime service account**.
   - Grant the **runtime service account** `roles/secretmanager.secretAccessor` only on its specific secrets.
2. **Verify Container Contract**:
   - Ensure the multi-stage `Dockerfile` runs as a non-root user, listens on `0.0.0.0:${PORT:-8080}`, and exposes `/health/live` and `/health/ready`.
3. **Author `.github/workflows/deploy-gcp-cloudrun.yml`**:
   - Set `permissions: { contents: read, id-token: write }` and `concurrency: { group: deploy-gcp-<service>-<env>, cancel-in-progress: false }`.
   - Authenticate with `google-github-actions/auth@v3` using `workload_identity_provider` and `service_account`.
   - Build and push immutable image `${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/${SERVICE}:${{ github.sha }}` to Artifact Registry.
   - Deploy with `google-github-actions/deploy-cloudrun@v3`, mounting secrets via `secrets: "DATABASE_URL=db-url:latest"`.
   - Run HTTP smoke test against the deployed revision URL (`curl -fsS "$SERVICE_URL/health/ready"`).
4. **Author `.github/workflows/rollback-gcp-cloudrun.yml`**:
   - `workflow_dispatch` accepting `service`, `region`, and `revision` to shift 100% traffic immediately.

### Brownfield Path

1. **Read-only audit**: Inspect existing `.github/workflows/*`, `Dockerfile`, and `gcloud` scripts.
2. **Conflict report**: Flag any stored JSON `GCP_SA_KEY`, `:latest` production tags, missing concurrency guards, or missing secret mounts.
3. **Incremental migration**: Stand up WIF alongside existing auth, verify one staging deploy via WIF, then delete the static JSON key from GitHub and GCP IAM.

## Owned Files & Environment Contract

- **Owned Files**: `.github/workflows/deploy-gcp-cloudrun.yml`, `.github/workflows/rollback-gcp-cloudrun.yml`, optional `infra/cloudrun/service.yaml`.
- **Environment Contract**:
  ```dotenv
  GCP_PROJECT_ID=my-gcp-project
  GCP_REGION=us-central1
  GCP_WORKLOAD_IDENTITY_PROVIDER=projects/123456789/locations/global/workloadIdentityPools/github/providers/github
  GCP_DEPLOY_SERVICE_ACCOUNT=github-deploy@my-gcp-project.iam.gserviceaccount.com
  GCP_ARTIFACT_REPO=services
  ```

## Verification & Smoke Tests

```bash
# Inspect active revisions & traffic split
gcloud run revisions list --service="${SERVICE}" --region="${GCP_REGION}"

# Verify readiness endpoint
curl -fsS "$(gcloud run services describe "${SERVICE}" --region="${GCP_REGION}" --format='value(status.url)')/health/ready"
```

## Common Failure Modes & Rollback

- **`Permission 'iam.serviceAccounts.actAs' denied`**: Deploy SA lacks `roles/iam.serviceAccountUser` on the Cloud Run runtime SA.
- **Container failed to start and listen on `PORT`**: App hardcoded a port instead of reading `process.env.PORT` / `PORT` or bound to `127.0.0.1` instead of `0.0.0.0`.
- **Rollback**: Instantly shift 100% traffic back to the previous healthy revision without rebuilding:
  ```bash
  gcloud run services update-traffic "${SERVICE}" \
    --to-revisions="${PREVIOUS_REVISION}=100" \
    --region="${GCP_REGION}"
  ```
