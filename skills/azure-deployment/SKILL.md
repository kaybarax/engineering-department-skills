---
name: azure-deployment
description: >-
  Deploy containerized microservices to Azure Container Apps (ACA) and static
  frontends to Azure Static Web Apps using keyless Entra ID OIDC federated
  credentials, Azure Container Registry (ACR), Azure Key Vault, revision traffic
  splitting, and instant rollbacks.
---

# Azure Deployment

## Purpose & When to Use

Use this skill when deploying containerized APIs, gateways, workers, or web applications to **Microsoft Azure**—targeting **Azure Container Apps (ACA)** for microservices/containers and **Azure Static Web Apps (SWA)** for static/JAMstack frontends—using keyless **OIDC Federated Credentials** and **Azure Key Vault**.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring configs or workflows, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Managed Container Environment (ACA) + Revision-Based Blue/Green Deployment** — isolate internal microservices on an ACA environment VNet/internal ingress, expose only the public gateway/web edge, and bind secrets via Managed Identity + Key Vault.
- **Recommended Design Patterns**:
  - **Keyless OIDC Federation (Entra ID)**: Authenticate GitHub Actions via federated identity credentials (`azure/login@v2`); never store long-lived service principal client secrets.
  - **Managed Identity + Secret Reference Pattern**: Container Apps pull secrets from Azure Key Vault at runtime via System/User-Assigned Managed Identity.
  - **Immutable Revision Traffic Routing**: Every deployment creates a versioned revision (`<app>--<sha>`), enabling canary weights and sub-second rollbacks.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Single service repo (`Dockerfile`, `.github/workflows/deploy-azure-aca.yml` or `deploy-azure-swa.yml`).
  - **`monorepo` (Optional)**: Path-filtered workflows targeting `apps/<service>` and shared ACA environment.
- **Execution Mode**:
  - **`greenfield`**: Configure Entra ID OIDC federation docs, ACA/SWA GitHub Actions workflow, Key Vault secret references, health probes, and rollback script.
  - **`brownfield`**: Audit existing Azure workflows for legacy `AZURE_CREDENTIALS` JSON secrets, admin-enabled ACR passwords, or plaintext ACA secrets; migrate incrementally to OIDC + Managed Identity + Key Vault.

## Handoff Contract

- **Consumes**: Service `Dockerfile` (or static build output), `/health/ready` endpoint, `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, ACR name, Resource Group, and Key Vault secret URIs.
- **Produces**: `.github/workflows/deploy-azure-aca.yml` (and/or `deploy-azure-swa.yml`), Key Vault secret reference config, and revision rollback runbook.
- **Next Recommended Skills**: `terraform-terragrunt-iac`, `env-secrets-management`, `opentelemetry-jaeger-tracing`, `prometheus-metrics-alerting`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (Microsoft Learn / GitHub Marketplace):
- `azure/login` (e.g., `@v2`), `azure/container-apps-deploy-action`, `Azure/static-web-apps-deploy`
- Current `az containerapp` CLI revision & Key Vault flags and Entra ID immutable subject identifier guidance

## Inputs to Confirm

1. Target Azure service: **Azure Container Apps (ACA)** (APIs, gateways, workers, SSR web) or **Azure Static Web Apps (SWA)** (SPA/static web)?
2. Topology: `standalone` or `monorepo` (`apps/<service>`)?
3. Ingress visibility: `external` (public gateway/web) or `internal` (private backend microservices inside the ACA environment)?
4. Key Vault name and runtime secrets to bind via Managed Identity?

## Step-by-Step Procedure

### Greenfield Path

1. **Configure Secretless OIDC Federated Credentials (Entra ID)**:
   - Create a User-Assigned Managed Identity or App Registration with a Federated Credential scoped to `repo:ORG/REPO:environment:production` (`issuer: https://token.actions.githubusercontent.com`, `audience: api://AzureADTokenExchange`).
   - Assign least-privilege RBAC roles: `AcrPush` on ACR, `Contributor` (or custom Container Apps deploy role) on the target Resource Group.
2. **Wire Managed Identity + Azure Key Vault**:
   - Assign Managed Identity to the Container App and grant `Key Vault Secrets User` on the Key Vault.
   - Reference secrets by `keyVaultUrl` rather than plaintext values, and map them to container `env` via `secretRef`.
3. **Author `.github/workflows/deploy-azure-aca.yml`**:
   - Set `permissions: { id-token: write, contents: read }` and `concurrency: { group: deploy-azure-<app>-<env>, cancel-in-progress: false }`.
   - Authenticate via `azure/login@v2` (`client-id`, `tenant-id`, `subscription-id`).
   - Build and push immutable `${ACR_LOGIN_SERVER}/${APP_NAME}:${{ github.sha }}` (using `az acr login` or `az acr build`).
   - Deploy via `azure/container-apps-deploy-action` (or `az containerapp update` with `--revision-suffix`), configuring liveness/readiness probes on `/health/live` and `/health/ready`.
   - Run post-deploy smoke test against the Container App FQDN.
4. *(Optional Static Frontend)* **Author `.github/workflows/deploy-azure-swa.yml`** using `Azure/static-web-apps-deploy` with automatic PR preview environments and cleanup on PR close.

### Brownfield Path

1. **Read-only audit**: Inspect existing `.github/workflows/*`, Bicep/Terraform files, and ACA revision mode (`Single` vs `Multiple`).
2. **Conflict report**: Flag `AZURE_CREDENTIALS` static JSON secrets, ACR admin passwords, `Single` revision mode blocking canary/rollback, or plaintext secrets.
3. **Incremental migration**: Enable `Multiple` revision mode on ACA, switch CI auth to OIDC in a staging environment first, then revoke old service principal secrets.

## Owned Files & Environment Contract

- **Owned Files**: `.github/workflows/deploy-azure-aca.yml`, optional `.github/workflows/deploy-azure-swa.yml`, optional `infra/azure/containerapp.yaml`.
- **Environment Contract**:
  ```dotenv
  AZURE_CLIENT_ID=00000000-0000-0000-0000-000000000000
  AZURE_TENANT_ID=00000000-0000-0000-0000-000000000000
  AZURE_SUBSCRIPTION_ID=00000000-0000-0000-0000-000000000000
  AZURE_RESOURCE_GROUP=rg-app-prod
  AZURE_ACR_NAME=myregistry
  AZURE_KEY_VAULT_URL=https://myvault.vault.azure.net
  ```

## Verification & Smoke Tests

```bash
# List active Container App revisions and traffic weights
az containerapp revision list -n "${APP_NAME}" -g "${AZURE_RESOURCE_GROUP}" -o table

# Smoke-test readiness endpoint
FQDN="$(az containerapp show -n "${APP_NAME}" -g "${AZURE_RESOURCE_GROUP}" --query properties.configuration.ingress.fqdn -o tsv)"
curl -fsS "https://${FQDN}/health/ready"
```

## Common Failure Modes & Rollback

- **`AADSTS70021: No matching federated identity record found`**: Subject claim in Entra ID doesn't match the GitHub job's `environment` or `ref`—verify the exact `sub` claim.
- **ACA cannot pull from ACR**: Ensure the Container App's Managed Identity has `AcrPull` on the registry.
- **Rollback**: Shift 100% traffic back to the last known-good revision and deactivate the faulty revision:
  ```bash
  az containerapp traffic set -n "${APP_NAME}" -g "${AZURE_RESOURCE_GROUP}" \
    --revision-weight "${STABLE_REVISION}=100"
  az containerapp revision deactivate -n "${APP_NAME}" -g "${AZURE_RESOURCE_GROUP}" \
    --revision "${BROKEN_REVISION}"
  ```
