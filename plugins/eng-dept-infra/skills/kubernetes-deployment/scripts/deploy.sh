#!/usr/bin/env bash
# Deploy one service with Kustomize. Copy to k8s/deploy.sh. Never rebuilds: it takes a digest that was already built.
#   KUBE_CONTEXT=<context> IMAGE_REGISTRY=ghcr.io/org IMAGE_DIGEST=sha256:... k8s/deploy.sh <command> <staging|production>
# Commands: validate (offline) | diff | apply | verify | rollback
# SERVICE (default: app) is the Deployment name. Production apply and rollback need DEPLOY_APPROVED=<the digest | rollback>.
set -euo pipefail
cd "$(dirname "$0")"
cmd=${1:-} env=${2:-}
service=${SERVICE:-app}
[[ -n "$cmd" && -n "$env" && -d "overlays/$env" ]] || { echo "usage: $0 <validate|diff|apply|verify|rollback> <overlay>" >&2; exit 2; }
[[ "$cmd" == validate ]] || : "${KUBE_CONTEXT:?set KUBE_CONTEXT; the current context is never used}"

work=""
trap '[[ -z "$work" ]] || rm -rf "$work"' EXIT
render() {
  : "${IMAGE_REGISTRY:?}" "${IMAGE_DIGEST:?}"
  [[ "$IMAGE_DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "IMAGE_DIGEST must be sha256:<64 hex>" >&2; exit 2; }
  work=$(mktemp -d "./.deploy.XXXXXX")
  cat >"$work/kustomization.yaml" <<YAML
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources: [../overlays/${env}]
images:
  - name: ${service}
    newName: ${IMAGE_REGISTRY%/}/${service}
    digest: ${IMAGE_DIGEST}
YAML
  kubectl kustomize "$work" >"$work/out.yaml"
  grep -q "image: ${IMAGE_REGISTRY%/}/${service}@${IMAGE_DIGEST}" "$work/out.yaml" || { echo "image was not replaced; check the image name in base/deployment.yaml" >&2; exit 1; }
}
k() { kubectl --context "$KUBE_CONTEXT" "$@"; }
namespace() { kubectl kustomize "overlays/$env" | awk '/^kind: Namespace/ { n = 1 } n && /^  name:/ { print $2; exit }'; }
approved() {
  [[ "$env" != production || "${DEPLOY_APPROVED:-}" == "$1" ]] || { echo "refusing: production needs DEPLOY_APPROVED=$1, set by a person or a protected CI environment" >&2; exit 1; }
}
case "$cmd" in
  validate)
    render
    if command -v kubeconform >/dev/null; then check=(kubeconform); else check=(docker run --rm -i ghcr.io/yannh/kubeconform:v0.8.0@sha256:faffaf43f95aa6425306e1ab8d6fcad72acb9049158f38e574c085ea1ec0f64e); fi
    "${check[@]}" -strict -summary -kubernetes-version "${KUBE_VERSION:-1.36.0}" -schema-location default \
      -schema-location 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json' \
      <"$work/out.yaml"
    ;;
  diff) render; k diff -f "$work/out.yaml" ;;
  apply)
    render
    approved "$IMAGE_DIGEST"
    ns=$(namespace)
    echo "context=$KUBE_CONTEXT namespace=$ns"
    echo "previous=$(k -n "$ns" get deployment "$service" -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || echo none)"
    k apply -f "$work/out.yaml"
    if ! k -n "$ns" rollout status "deployment/$service" --timeout="${TIMEOUT:-300s}"; then
      k -n "$ns" get pods -l "app.kubernetes.io/name=$service" -o wide >&2
      k -n "$ns" get events --sort-by=.lastTimestamp 2>/dev/null | tail -10 >&2
      echo "rollout failed; old pods still serve. Undo: $0 rollback $env" >&2
      exit 1
    fi
    ;;
  verify)
    ns=$(namespace)
    want=${IMAGE_DIGEST:?}
    k -n "$ns" rollout status "deployment/$service" --timeout=60s
    got=$(k -n "$ns" get deployment "$service" -o jsonpath='{.spec.template.spec.containers[0].image}')
    [[ "$got" == *"@$want" ]] || { echo "FAIL running $got, wanted $want" >&2; exit 1; }
    # port-forward enters through the kubelet. The API server's service proxy would be stopped by the NetworkPolicy.
    work=$(mktemp -d "./.deploy.XXXXXX")
    # Not through k(): then $! would be a subshell and kubectl would stay behind.
    kubectl --context "$KUBE_CONTEXT" -n "$ns" port-forward --address 127.0.0.1 "deployment/$service" :http >"$work/forward" 2>&1 &
    forward=$!
    trap 'kill "$forward" 2>/dev/null || true; rm -rf "$work"' EXIT
    port=""
    for _ in $(seq 1 40); do
      port=$(sed -nE 's/^Forwarding from 127\.0\.0\.1:([0-9]+).*/\1/p' "$work/forward" | head -1)
      [[ -z "$port" ]] || break
      sleep 0.5
    done
    [[ -n "$port" ]] || { echo "FAIL port-forward:" >&2; cat "$work/forward" >&2; exit 1; }
    for path in /health/live /health/ready; do
      code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "http://127.0.0.1:${port}${path}" || true)
      [[ "$code" == 200 ]] || { echo "FAIL $path returned $code" >&2; exit 1; }
      echo "PASS $path"
    done
    ;;
  rollback)
    ns=$(namespace)
    approved rollback
    k -n "$ns" rollout undo "deployment/$service"
    k -n "$ns" rollout status "deployment/$service" --timeout="${TIMEOUT:-300s}"
    k -n "$ns" get deployment "$service" -o jsonpath='{.spec.template.spec.containers[0].image}{"\n"}'
    ;;
  *) echo "unknown command '$cmd'" >&2; exit 2 ;;
esac
