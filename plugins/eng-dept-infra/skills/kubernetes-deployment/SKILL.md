---
name: kubernetes-deployment
description: "Use when deploying a container to Kubernetes, k3s, EKS, GKE, AKS or DOKS, writing manifests or Kustomize overlays, fixing probes, rollouts, HPA or 502s during deploys, or rolling back."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Kubernetes Deployment

## Purpose & When to Use

Deploys one service, by digest, to any conformant cluster with Kustomize. Not worth a cluster for one or two services on one machine: use `self-managed-vps-cloud`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing manifests, charts, namespaces and edge.

**Usually fits here:**

- **Base plus overlays**, with the edge as a swappable **component** (Gateway API or Ingress).
- **Immutable artefact**: the digest is injected at deploy time; manifests never name a tag.
- **Health probes and graceful drain**: startup, liveness and readiness are different questions; traffic stops before the process does.
- **Rolling update with no unavailable pods**: old pods keep serving when a rollout fails.
- **Least privilege**: non-root, read-only filesystem, NetworkPolicy that allows only what is needed.
- **Sidecar or operator** only where it exists already or a named need (network policy, stateful lifecycle) cannot be met by the app or a managed service.

**Usually wrong here:**

- Service mesh or own operator for a few services (a platform to run); databases in the cluster when the team does not operate them; liveness that checks dependencies (one outage restarts everything).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: `apply`, `rollback`, anything that deletes objects, and production.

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

- **standalone** (default): `k8s/` in the service repository. **monorepo**: `infra/kubernetes/<service>/`. Cluster-wide things (gateway, issuer, operators) belong to a platform repository.
- **greenfield**: copy the assets. **brownfield**: harden in small steps with `diff` first. Helm project? Keep Helm and apply the same rules to its templates.

## Handoff Contract

- **Consumes**: `IMAGE_REGISTRY`, `IMAGE_DIGEST`, port, health paths, secret name, domain, context name.
- **Produces**: manifests, `k8s/deploy.sh`, rollout evidence, previous digest in the manifest.
- **Next Recommended Skills**: `prometheus-metrics-alerting`, `log-aggregation`, `dns-domain-cutover`, `cost-budget-alerts`.

## Prerequisites & Latest-Version Check

`kubectl` within one minor version of the server (`kubectl --context <ctx> version`). `kubeconform` or Docker for schema checks. Cluster needs: metrics-server for the HPA, a CNI that enforces NetworkPolicy, a Gateway or Ingress controller.

**ingress-nginx is retired upstream (March 2026): no releases and no security fixes.** Do not install it. New clusters: Gateway API with an implementation chosen from the Gateway API documentation. Clusters that already run Traefik, HAProxy or a cloud Ingress: the Ingress component. Clusters still on ingress-nginx: report it and plan a migration.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Context and namespace. 2. Edge: `gateway` or `ingress` component, with Gateway name and namespace or ingress class.
3. How secrets reach the cluster (External Secrets, Sealed Secrets, SOPS). 4. Measured CPU and memory. 5. Stateful services: managed, unless the team operates them already.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets/k8s](assets/k8s/base/kustomization.yaml) to `k8s/` and [deploy.sh](scripts/deploy.sh) to `k8s/deploy.sh`. Replace the service name `app` everywhere, including the overlays, and set the port, hostnames, namespaces and resources.
2. Pick one edge component per overlay. Label the edge's namespace `edge=true` and the namespace of Prometheus and the prober `monitoring=true`, or change the NetworkPolicy selectors.
3. The secret (`app-secrets`) must exist before the first rollout. Commit no secret values.
4. `bash k8s/deploy.sh validate staging`.
5. `bash k8s/deploy.sh diff staging`. **Approval stop**: context, namespace, digest, and what the diff deletes or restarts. Then `apply`, `verify`.
6. Production: same digest, `DEPLOY_APPROVED=<digest>` set by a person or a protected CI environment.

```bash
export KUBE_CONTEXT=<context> IMAGE_REGISTRY=ghcr.io/org IMAGE_DIGEST=sha256:... SERVICE=app
bash k8s/deploy.sh validate staging && bash k8s/deploy.sh diff staging   # diff exits 1 when there are differences
bash k8s/deploy.sh apply staging && bash k8s/deploy.sh verify staging
```

CI on GitHub: [deploy-kubernetes.yml](assets/deploy-kubernetes.yml) goes through the shared gate (`release-gate.yml`, `scripts/release-gate.sh`, `.github/release-gate.json` from `deployable-service-contract`) and calls only this script. [kube-login.sh](scripts/kube-login.sh), copied to `scripts/`, logs in with GitHub's OIDC token where the API server trusts that issuer (variables `KUBE_SERVER`, `KUBE_CA_DATA`, `KUBE_AUDIENCE`, optional `KUBE_CONTEXT`); managed clusters replace that one step with their cloud's OIDC login. Give the mapped user a Role in that namespace only: apply these kinds, read pods and events, and `pods/portforward` for `verify`. GitHub environments are named like the overlays. Not verified on GitHub or against a real cluster login.

### Brownfield Path

```bash
export CTX=<context> NS=<namespace>
kubectl --context $CTX version
kubectl --context $CTX -n $NS get deploy,sts,svc,ingress,hpa,pdb,networkpolicy
kubectl --context $CTX -n $NS get deploy -o json | jq -r '.items[] | .metadata.name as $n | .spec.template.spec.containers[] | "\($n) \(.image) probes=\([has("startupProbe"),has("readinessProbe"),has("livenessProbe")]) limits=\(.resources.limits)"'
kubectl --context $CTX get ingressclass,gatewayclass
kubectl kustomize k8s/overlays/staging | kubeconform -strict -summary      # or: helm template . | kubeconform ...
```

Order of change, one per release: digests, probes, requests, PDB and HPA, security context, read-only filesystem, NetworkPolicy last. Remove `replicas` from the manifest when adding an HPA, or each apply resets the count. `spec.selector` is immutable: do not add labels to it on an existing Deployment.

### Day to day

Deploy: new digest, `diff`, approval, `apply`, `verify`. Config change: edit the overlay's `configMapGenerator`; the name hash triggers a rollout. Failing rollout: old pods keep serving (`maxUnavailable: 0`); read `describe` and `logs --previous` before changing anything.

## Owned Files & Environment Contract

`k8s/**`, `scripts/kube-login.sh`, `.github/workflows/deploy-kubernetes.yml`. Variables: `KUBE_CONTEXT` (required; the current context is never used), `IMAGE_REGISTRY`, `IMAGE_DIGEST`, `SERVICE`, `KUBE_VERSION` (schema check), `DEPLOY_APPROVED`.

## Verification & Smoke Tests

```bash
bash k8s/deploy.sh validate production      # offline schema check
bash k8s/deploy.sh verify staging           # rollout, running digest, both health paths
kubectl --context $KUBE_CONTEXT -n app-staging get hpa app   # TARGETS must show a number, not <unknown>
kubectl --context $KUBE_CONTEXT -n default run np --rm -i --restart=Never --image=busybox:1.37@sha256:a7dbc319b1438115a207e11930dc4bb3e643dcb3ec0bdd694bb36cd8fad289ec -- wget -T 5 -qO- http://app.app-staging/health/live
```

The last command must **fail**; success means NetworkPolicy is not enforced.

## Common Failure Modes & Rollback

- **502 during a rollout**: pre-stop sleep shorter than endpoint removal, or the app ignores SIGTERM. The built-in `sleep` action works without a shell; on clusters older than 1.30 use an image with a shell and `exec`.
- **CreateContainerConfigError**: the secret or config map is missing.
- **`verify` fails at port-forward**: the caller lacks `pods/portforward`. It does not use the API server's proxy, which the NetworkPolicy blocks.
- **Targets down in Prometheus**: its namespace has no `monitoring=true` label.
- **`runAsNonRoot` refuses the image**: the image user is a name; make it numeric (`deployable-service-contract`).
- **Rollback**: preferred, `apply` the previous digest. Fast path, `deploy.sh rollback <env>` (approval), then redeploy that digest so the live object matches the manifests. Neither undoes migrations. Removing the namespace or a PersistentVolumeClaim deletes data and needs its own approval.
