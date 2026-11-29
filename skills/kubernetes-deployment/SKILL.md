---
name: kubernetes-deployment
description: >-
  Author cloud-agnostic Kubernetes manifests, Kustomize overlays, or Helm
  charts with non-root security contexts, liveness/readiness probes, HPA,
  PodDisruptionBudgets, Ingress/TLS, RBAC, and deploy/verify/rollback scripts.
---

# Kubernetes Deployment

## Purpose & When to Use

Use this skill when deploying containerized services to any CNCF-conformant Kubernetes cluster (EKS, GKE, AKS, DigitalOcean DOKS, Hetzner/k3s, or local kind/k3d). Provides production-grade manifests, Kustomize environment overlays (or Helm charts), health probes, autoscaling, ingress/TLS, RBAC, and automated rollout verification scripts without cloud-provider lock-in.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing manifests, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Declarative Container Orchestration (Base + Overlays)** — keep cloud-agnostic workload specs in `base/` and isolate environment-specific replicas, domains, resource limits, and storage classes in `overlays/{dev,staging,prod}/`.
- **Recommended Design Patterns**:
  - **Immutable Artifact Promotion**: Pin container images by immutable tag/digest (`<registry>/<service>:<git-sha>`) rather than `:latest` across environments.
  - **Self-Healing Probes & Graceful Drain**: Pair `startupProbe`, `readinessProbe` (`/health/ready`), `livenessProbe` (`/health`), and `preStop` sleep hooks with `RollingUpdate` (`maxUnavailable: 0` or `1`) and `PodDisruptionBudget`.
  - **Least-Privilege Pod Security**: Enforce `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`, dropped Linux capabilities (`drop: ["ALL"]`), and dedicated `ServiceAccount` RBAC.
  - **Externalized Config & Secrets**: Separate non-sensitive `ConfigMap` values from `Secret` references (compatible with External Secrets Operator / Sealed Secrets / CSI drivers).

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: `k8s/` (or `deploy/k8s/`) inside a single service repository deploying one workload, its `Service`, `HPA`, `PDB`, `ConfigMap`, and `Ingress`.
  - **`monorepo` (Optional)**: Root `infra/kubernetes/` containing shared namespace/RBAC/ingress plus per-service deployments (`api`, `web`, `worker`, `observability`).
- **Execution Mode**:
  - **`greenfield`**: Create `base/` manifests + `overlays/{dev,staging,prod}/` Kustomize structure (or Helm chart), `deploy.sh` / `verify.sh` scripts, and optional NetworkPolicies.
  - **`brownfield`**: Run a read-only audit of existing manifests (`kubectl diff`, `kubeconform`, or `helm lint`). Report missing resource requests/limits, missing readiness probes, root containers, `:latest` tags, or plaintext secrets; harden incrementally without downtime.

## Handoff Contract

- **Consumes**: Service container image URI, port, `/health` & `/health/ready` paths, required env vars & secrets, domain names, and target Kubernetes distribution.
- **Produces**: `k8s/base/*`, `k8s/overlays/{dev,staging,prod}/*` (or Helm chart), `k8s/deploy.sh`, and rollout verification/rollback commands.
- **Next Recommended Skills**: `terraform-terragrunt-iac`, `ci-cd-github-actions`, `opentelemetry-jaeger-setup`, `nginx-reverse-proxy`.

## Prerequisites & Latest-Version Check

Before generating manifests, **verify the latest stable versions and Kubernetes API versions on the web** (kubernetes.io / CNCF):
- Target Kubernetes minor version & API stability (`apps/v1`, `networking.k8s.io/v1`, `autoscaling/v2`, `policy/v1`, `gateway.networking.k8s.io/v1` if using Gateway API)
- `kubectl`, `kustomize` (or `helm`), `kubeconform` (schema validator), and `cert-manager` / `ingress-nginx` (or Traefik/Gateway API) versions

## Inputs to Confirm

1. Topology: `standalone` (`k8s/` for one service) or `monorepo` (`infra/kubernetes/` for multiple services)?
2. Packaging format: Kustomize (`base/` + `overlays/`, default) or Helm chart?
3. Ingress & TLS controller: `ingress-nginx` + `cert-manager` (Let's Encrypt), Traefik, or Gateway API?
4. Stateful backing services: Managed external DB/Redis (recommended for production) or in-cluster StatefulSets (for dev/ephemeral)?

## Step-by-Step Procedure

### Greenfield Path

1. **Create Kustomize layout**:
   ```text
   k8s/
     base/
       kustomization.yaml
       namespace.yaml
       rbac.yaml
       configmap.yaml
       deployment.yaml
       service.yaml
       hpa.yaml
       pdb.yaml
       ingress.yaml
       networkpolicy.yaml
     overlays/
       dev/kustomization.yaml
       staging/kustomization.yaml
       prod/kustomization.yaml
     deploy.sh
   ```
2. **Author hardened `deployment.yaml`**:
   - Set standard `app.kubernetes.io/{name,component,part-of,version}` labels and Prometheus scrape annotations (`prometheus.io/scrape`, `port`, `path`).
   - Configure pod `securityContext` (`runAsNonRoot: true`, `runAsUser: 1001`, `fsGroup: 1001`) and container `securityContext` (`allowPrivilegeEscalation: false`, `capabilities: { drop: ["ALL"] }`).
   - Define explicit CPU/memory `requests` and `limits`.
   - Add `startupProbe`, `readinessProbe` (`/health/ready`), and `livenessProbe` (`/health`), plus `lifecycle.preStop` (`sleep 5`) for zero-downtime draining.
   - Inject non-sensitive config via `configMapKeyRef` and secrets via `secretKeyRef` (never commit real secrets to `secrets.yaml`; commit `secrets.example.yaml` or `ExternalSecret`).
3. **Add resilience & routing**:
   - `hpa.yaml` (`autoscaling/v2`): Scale on CPU (e.g., 70%) and memory (80%) between `minReplicas` and `maxReplicas`.
   - `pdb.yaml` (`policy/v1`): `minAvailable: 1` (or `maxUnavailable: 1`) for multi-replica workloads.
   - `ingress.yaml` (`networking.k8s.io/v1`): TLS block with `cert-manager.io/cluster-issuer: letsencrypt-prod`, SSL redirect, body size limit, and WebSocket timeouts.
   - `networkpolicy.yaml`: Restrict ingress to Ingress Controller / authorized peer pods only.
4. **Create `k8s/deploy.sh` (with `set -euo pipefail`)**:
   - Support subcommands: `validate` (`kubectl kustomize` + `kubeconform`), `diff` (`kubectl diff -k`), `apply` (`kubectl apply -k`), `verify` (`kubectl rollout status` + probe check), `rollback` (`kubectl rollout undo`), and `cleanup`.

### Brownfield Path

1. **Read-only audit**: Inspect existing YAML/Helm templates and run `kubectl kustomize` / `kubeconform -strict`.
2. **Conflict report**: Flag deprecated APIs (e.g., `autoscaling/v2beta2`, `extensions/v1beta1`), missing `requests`/`limits`, root containers, or missing `readinessProbe`.
3. **Non-destructive hardening**:
   - Preview all changes with `kubectl diff -k overlays/<env>` before applying.
   - Apply `PDB`, `HPA`, and probe improvements first; verify rollout health before enforcing strict `NetworkPolicy` or `readOnlyRootFilesystem`.

## Owned Files & Environment Contract

- **Owned Files**: `k8s/base/*.yaml`, `k8s/overlays/{dev,staging,prod}/kustomization.yaml`, `k8s/deploy.sh`, `k8s/secrets.example.yaml`.
- **Environment Contract**:
  ```dotenv
  KUBE_CONTEXT=my-cluster
  KUBE_NAMESPACE=app-prod
  APP_IMAGE=ghcr.io/org/service:sha-abc1234
  ```

## Verification & Smoke Tests

```bash
# Render & schema-validate manifests offline
kubectl kustomize k8s/overlays/staging | kubeconform -strict -summary

# Preview live cluster diff (no mutations)
kubectl diff -k k8s/overlays/staging

# Apply and wait for zero-downtime rollout
kubectl apply -k k8s/overlays/staging
kubectl -n app-staging rollout status deployment/api-deployment --timeout=180s
kubectl -n app-staging get pods,hpa,ingress
```

## Common Failure Modes & Rollback

- **`CrashLoopBackOff` / `ImagePullBackOff`**: Inspect with `kubectl describe pod <pod>` and `kubectl logs <pod> --previous`; verify `imagePullSecrets` and required secret keys.
- **Readiness probe fails during slow boot**: Add a `startupProbe` with higher `failureThreshold` so `livenessProbe` does not kill the container mid-boot.
- **502 errors during rolling updates**: Ensure `preStop` sleep (5–10s) and graceful SIGTERM handling in the app match ingress endpoint deregistration.
- **Rollback**: Run `kubectl -n <ns> rollout undo deployment/<name>` and verify with `kubectl -n <ns> rollout status deployment/<name>`.
