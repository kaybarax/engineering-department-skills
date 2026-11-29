#!/usr/bin/env bash
# Install as scripts/verify.d/40-go.sh. Run from the repository root.
# GO_MODULE_DIRS: space-separated module folders, default "."
# GO_COVERAGE_MIN: percent, optional. GO_TEST_TAGS: build tags such as "integration", optional.
set -euo pipefail

# Pinned here so CI needs only Go. Check proxy.golang.org/<module>/@latest before raising.
golangci_lint=github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.15.0
govulncheck=golang.org/x/vuln/cmd/govulncheck@v1.10.0

command -v go >/dev/null || { echo "go is not installed" >&2; exit 2; }
work=$(mktemp -d)
trap 'rm -rf "${work}"' EXIT
read -r -a modules <<<"${GO_MODULE_DIRS:-.}"
root=$PWD
for dir in "${modules[@]}"; do
  echo "--- ${dir}"
  cd "${root}/${dir}"
  [[ -f go.mod ]] || { echo "no go.mod in ${dir}" >&2; exit 2; }
  tags=${GO_TEST_TAGS:-}
  # Built inside the module so the tools use a Go at least as new as the module's. GOTOOLCHAIN applies to this
  # build only: go run would also pass a newer toolchain to govulncheck, which then checks the wrong standard library.
  env -u GOOS -u GOARCH GOFLAGS='' GOTOOLCHAIN=auto GOBIN="${work}/bin" go install "${golangci_lint}"
  env -u GOOS -u GOARCH GOFLAGS='' GOTOOLCHAIN=auto GOBIN="${work}/bin" go install "${govulncheck}"
  go mod tidy -diff
  go mod verify
  "${work}/bin/golangci-lint" config verify
  "${work}/bin/golangci-lint" run --build-tags "${tags}" ./...
  "${work}/bin/golangci-lint" fmt --diff ./...
  profile=${work}/cover.out
  log=${work}/test.json
  code=0
  go test -json -race -shuffle=on -count=1 -tags "${tags}" -coverprofile="${profile}" -coverpkg=./... ./... >"${log}" || code=$?
  # go test exits 0 when no test matches, so tests are counted.
  passed=$(grep -c '"Action":"pass".*"Test":' "${log}" || true)
  skipped=$(grep -c '"Action":"skip".*"Test":' "${log}" || true)
  if ((code != 0)); then
    sed -n 's/.*"Output":"\(.*\)"}$/\1/p' "${log}" | sed 's/\\n$//; s/\\t/  /g; s/\\"/"/g' | grep -vE '^(=== |--- PASS|PASS$|ok )' >&2 || true
    echo "go test failed (exit ${code})" >&2
    exit 1
  fi
  ((passed > 0)) || { echo "no Go test ran in ${dir}" >&2; exit 1; }
  total=$(go tool cover -func="${profile}" | awk '/^total:/ {sub("%", "", $3); print $3}')
  echo "${passed} passed, ${skipped} skipped, coverage ${total}%"
  if [[ -n ${GO_COVERAGE_MIN:-} ]] && awk -v a="${total}" -v b="${GO_COVERAGE_MIN}" 'BEGIN {exit !(a < b)}'; then
    echo "coverage ${total}% is below ${GO_COVERAGE_MIN}%" >&2
    exit 1
  fi
  "${work}/bin/govulncheck" ./...
done
