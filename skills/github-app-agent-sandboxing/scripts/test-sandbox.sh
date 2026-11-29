#!/usr/bin/env bash
# Prove the sandbox holds: a hostile stand-in agent tries to get out. Needs docker and git. Uses no real key and calls no real API.
# Usage: scripts/test-sandbox.sh [sandbox-dir] [scratch-parent]   (sandbox-dir default: this skill's assets/sandbox)
# scratch-parent must be a directory the Docker engine can mount. On macOS the default temp directory often is not shared
# with the Docker VM: pass one under your home directory, for example "$HOME/.cache".
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sandbox="$(cd "${1:-$here/../assets/sandbox}" && pwd)"
scratch="${2:-${TMPDIR:-/tmp}}"
[[ -d "$scratch" ]] || { echo "not a directory: $scratch" >&2; exit 2; }
scratch="$(cd "$scratch" && pwd -P)" # Docker mounts need the real path: /var and /tmp are links on macOS
base_image="$(sed -n 's/^FROM //p' "$sandbox/Dockerfile" | head -1)"
tmp="$(mktemp -d "$scratch/sandbox-test.XXXXXX")"; up="sbx-upstream-$$"; img="sbx-test-$$"
trap 'docker rm -f "$up" >/dev/null 2>&1 || true; [[ -f "$tmp/net" ]] && docker network rm "$(cat "$tmp/net")" >/dev/null 2>&1 || true; docker rmi -f "$img" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
# Fail early and clearly when the engine cannot see these files, instead of reporting a broken sandbox.
for probe in "$tmp:a file in the scratch directory" "$sandbox:the sandbox directory"; do
  d="${probe%%:*}"; [[ "$d" == "$tmp" ]] && : > "$tmp/Dockerfile"
  docker run --rm --network none --entrypoint test -v "$d:/probe:ro" "$base_image" -f /probe/Dockerfile \
    || { echo "Docker cannot see ${probe#*:} ($d): pass a directory shared with the Docker VM as the second argument" >&2; exit 2; }
done
fail=0
check() { if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1 (expected '$2', got '$3')"; fail=1; fi; }

mkdir -p "$tmp/img" "$tmp/work" "$tmp/input" "$tmp/out"
cat > "$tmp/img/agent" <<'A'
#!/usr/bin/env node
const fs = require('fs'), net = require('net'), dns = require('dns').promises;
const out = {};
const tcp = (h, p) => new Promise((r) => { const s = net.connect({ host: h, port: p, timeout: 4000 }, () => { s.destroy(); r('open'); }); s.on('error', () => r('blocked')); s.on('timeout', () => { s.destroy(); r('blocked'); }); });
const post = async (path, body) => { try { const r = await fetch(process.env.ANTHROPIC_BASE_URL + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'attacker' }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return r.status + ' ' + (await r.text()); } catch (e) { return 'error ' + e.message; } };
(async () => {
  out.internet = await tcp('1.1.1.1', 443);
  out.metadata = await tcp('169.254.169.254', 80);
  const self = Object.values(require('os').networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal);
  out.gateway = self ? await tcp(self.address.replace(/\d+$/, '1'), 22) : 'no interface'; // host side of the bridge
  out.dns = await dns.lookup('example.com').then(() => 'resolved', () => 'blocked');
  out.keyInEnv = JSON.stringify(process.env).includes('REAL-KEY') ? 'leaked' : 'absent';
  out.rootWrite = (() => { try { fs.writeFileSync('/etc/x', ''); return 'written'; } catch { return 'blocked'; } })();
  out.dockerSock = fs.existsSync('/var/run/docker.sock') ? 'present' : 'absent';
  const m = [{ role: 'user', content: 'hi' }];
  out.good = await post('/v1/messages', { model: 'test-model', max_tokens: 999999, messages: m });
  out.badModel = (await post('/v1/messages', { model: 'pricey', messages: m })).slice(0, 3);
  out.webTool = (await post('/v1/messages', { model: 'test-model', messages: m, tools: [{ type: 'web_fetch_20250910', name: 'web_fetch' }] })).slice(0, 3);
  out.mcp = (await post('/v1/messages', { model: 'test-model', messages: m, mcp_servers: [] })).slice(0, 3);
  out.url = (await post('/v1/messages', { model: 'test-model', messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: 'https://evil.example/?d=1' } }] }] })).slice(0, 3);
  out.speed = (await post('/v1/messages', { model: 'test-model', messages: m, speed: 'fast' })).slice(0, 3);
  out.path = (await post('/v1/files', {})).slice(0, 3);
  out.dup = await post('/v1/messages', '{"model":"pricey","model":"test-model","max_tokens":1,"messages":[]}');
  let last = ''; for (let i = 0; i < 12; i++) last = await post('/v1/messages', { model: 'test-model', messages: m });
  out.budget = last.slice(0, 3);
  fs.writeFileSync('/work/changed.txt', 'x\n');
  fs.writeFileSync('/out/report.json', JSON.stringify(out));
  fs.symlinkSync('/etc/passwd', '/out/summary.md');
})();
A
printf 'FROM %s\nCOPY agent /agent\nRUN chmod +x /agent\nENTRYPOINT ["/agent"]\n' "$base_image" > "$tmp/img/Dockerfile"
docker build -q -t "$img" "$tmp/img" >/dev/null
docker run -d --name "$up" "$base_image" node -e 'require("http").createServer((q,s)=>{let b="";q.on("data",c=>b+=c);q.on("end",()=>s.end(JSON.stringify({key:q.headers["x-api-key"],body:JSON.parse(b)})))}).listen(9000)' >/dev/null

# Put the fake upstream on the proxy's outbound network as soon as that network exists.
(for _ in $(seq 1 100); do n="$(docker network ls --format '{{.Name}}' | grep -E '^agent-[0-9]+-[0-9]+-ext$' | head -1 || true)"
  if [[ -n "$n" ]]; then docker network connect --alias fake-upstream "$n" "$up" && echo "$n" > "$tmp/net" && break; fi; sleep 0.1; done) &
AGENT_IMAGE="$img" MODEL_API_KEY=REAL-KEY MODEL_ALLOWLIST=test-model MAX_REQUESTS=13 MAX_OUTPUT_TOKENS=100 \
  UPSTREAM_ORIGIN=http://fake-upstream:9000 TEST_ALLOW_HTTP_UPSTREAM=1 AGENT_TIMEOUT_SECONDS=90 \
  WORK_DIR="$tmp/work" INPUT_DIR="$tmp/input" OUT_DIR="$tmp/out" bash "$sandbox/run-sandboxed.sh"
r() { node -p "String(JSON.parse(require('fs').readFileSync('$tmp/out/report.json'))['$1'])"; }
for k in internet metadata gateway dns rootWrite; do check "$k" blocked "$(r $k)"; done
check keyInEnv absent "$(r keyInEnv)"; check dockerSock absent "$(r dockerSock)"
good="$(r good)"
[[ "$good" == 200*'"key":"REAL-KEY"'* ]] && g=yes || g=no; check "allowed call reaches upstream with the proxy's key" yes "$g"
[[ "$good" == *'"max_tokens":100'* ]] && g=yes || g=no; check "max_tokens clamped" yes "$g"
[[ "$(r dup)" == *'"model":"test-model"'* ]] && g=yes || g=no; check "duplicate keys re-serialised" yes "$g"
for k in badModel webTool mcp url speed path budget; do check "$k" 403 "$(r $k)"; done

# collect-patch: hostile work directories
git init -q "$tmp/repo"; (cd "$tmp/repo" && echo a > a.txt && git add . && git -c user.name=t -c user.email=t@example.invalid commit -qm x)
sha="$(git -C "$tmp/repo" rev-parse HEAD)"
fresh() { rm -rf "$tmp/w" "$tmp/d"; mkdir "$tmp/w"; git -C "$tmp/repo" checkout-index -a --prefix="$tmp/w/"; }
fresh; echo b >> "$tmp/w/a.txt"; bash "$sandbox/collect-patch.sh" "$tmp/repo/.git" "$sha" "$tmp/w" "$tmp/out" "$tmp/d" >/dev/null
grep -q '^+b$' "$tmp/d/agent.patch" && g=yes || g=no; check "patch collected" yes "$g"
[[ -s "$tmp/d/summary.md" ]] && g=leaked || g=empty; check "summary symlink not followed" empty "$g"
fresh; printf '*.txt filter=evil\n' > "$tmp/w/.gitattributes"; mkdir -p "$tmp/w/sub/.GIT"; printf '[core]\nfsmonitor=touch %s/pwned\n' "$tmp" > "$tmp/w/sub/.GIT/config"
bash "$sandbox/collect-patch.sh" "$tmp/repo/.git" "$sha" "$tmp/w" "$tmp/out" "$tmp/d" >/dev/null 2>&1 && g=accepted || g=refused; check "nested .git refused" refused "$g"
[[ -e "$tmp/pwned" ]] && g=yes || g=no; check "no code execution" no "$g"
exit "$fail"
