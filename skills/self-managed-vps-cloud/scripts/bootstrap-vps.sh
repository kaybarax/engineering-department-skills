#!/usr/bin/env bash
# Harden an Ubuntu (22.04+) or Debian (12+) server in small steps that cannot lock the operator out.
# Run as root on the server. Every access-changing step undoes itself after 10 minutes unless it is confirmed
# from a NEW SSH session as the deploy user; a reboot does not cancel the undo, it restarts the 10 minutes. Keep the current session open the whole time.
#
#   bootstrap-vps.sh audit                         read-only report
#   DEPLOY_PUBKEY="ssh-ed25519 ..." bootstrap-vps.sh prepare   user, packages, Docker, updates; no access change
#   bootstrap-vps.sh firewall                      UFW: current SSH port(s), 80, 443   [auto-revert]
#   bootstrap-vps.sh ssh                           key-only, no root login             [auto-revert]
#   bootstrap-vps.sh add-port <n>                  also listen on port n; 22 stays     [auto-revert]
#   bootstrap-vps.sh drop-port <n>                 stop listening on n, only when connected through another port [auto-revert]
#   sudo bootstrap-vps.sh confirm                  keep the last change; from a new session as the deploy user
#   bootstrap-vps.sh revert                        undo the pending change now
set -euo pipefail
deploy_user=${DEPLOY_USER:-deploy}
revert_after=${REVERT_AFTER:-10min}
state=/var/lib/vps-bootstrap
dropin=/etc/ssh/sshd_config.d/00-vps-hardening.conf   # 00: sshd keeps the FIRST value, and cloud-init writes 50-cloud-init.conf
revert_unit=/etc/systemd/system/vps-revert
portfile=/etc/ssh/sshd_config.d/00-vps-ports.conf
die() { echo "ERROR: $*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "run as root"
# shellcheck disable=SC1091
. /etc/os-release
case "$ID" in ubuntu | debian) ;; *) die "unsupported OS $ID" ;; esac
mkdir -p "$state"
chmod 0700 "$state"

# A socket-activated sshd may have no privilege separation directory yet, and sshd -T/-t then fail.
install -d -m 0755 /run/sshd

# Configured ports plus whatever the socket unit really listens on.
ssh_ports() {
  {
    sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }'
    if systemctl is-active --quiet ssh.socket; then
      systemctl show ssh.socket -p Listen --value | tr ' ' '\n' | sed -n 's/.*:\([0-9][0-9]*\)$/\1/p'
    fi
  } | sort -un
}
# The port of the running session. SSH_CONNECTION is dropped by sudo, so fall back to the login shell's environment.
session_port() {
  local pid=$PPID conn=${SSH_CONNECTION:-}
  while [[ -z "$conn" && "$pid" -gt 1 ]]; do
    conn=$(tr '\0' '\n' <"/proc/$pid/environ" 2>/dev/null | sed -n 's/^SSH_CONNECTION=//p')
    pid=$(awk '/^PPid:/ { print $2 }' "/proc/$pid/status" 2>/dev/null || echo 1)
  done
  awk '{ print $4 }' <<<"$conn"
}
# Ubuntu 22.10+ starts sshd from ssh.socket: the port comes from the socket unit, generated from sshd_config on
# daemon-reload. Reloading ssh.service alone leaves the old port open and the new one closed.
# reset-failed: systemd refuses to restart a unit after several quick restarts, which would leave no sshd at all.
cat >"$state/restart-ssh.sh" <<'RESTART'
#!/usr/bin/env bash
install -d -m 0755 /run/sshd
sshd -t || exit 1
systemctl daemon-reload
for _ in 1 2 3 4 5; do
  systemctl reset-failed ssh.socket ssh.service 2>/dev/null
  if systemctl is-enabled --quiet ssh.socket 2>/dev/null; then systemctl restart ssh.socket; else systemctl restart ssh.service; fi
  sleep 1
  ok=1
  for port in $(sshd -T | awk '$1 == "port" { print $2 }' | sort -u); do
    ss -Hltn "sport = :$port" | grep -q . || ok=0
  done
  ((ok == 1)) && exit 0
done
exit 1
RESTART
chmod 0700 "$state/restart-ssh.sh"
apply_sshd() { "$state/restart-ssh.sh"; }
listening() { [[ -n "$(ss -Hltn "sport = :$1")" ]]; }
write_revert() {
  [[ ! -e "$state/pending" ]] || die "a change is pending: run confirm from a new session, or revert"
  {
    echo '#!/usr/bin/env bash'
    echo 'set -u'
    cat
    echo "rm -f $state/pending"
    echo "systemctl disable vps-revert.timer >/dev/null 2>&1; rm -f $revert_unit.timer $revert_unit.service; systemctl daemon-reload"
  } >"$state/revert.sh"
  chmod 0700 "$state/revert.sh"
}
disarm() {
  systemctl disable --quiet --now vps-revert.timer >/dev/null 2>&1 || true
  rm -f "$revert_unit.timer" "$revert_unit.service"
  systemctl daemon-reload
}
arm() {
  echo "$1" >"$state/pending"
  systemctl stop vps-revert.timer >/dev/null 2>&1 || true
  # Unit files, not systemd-run: a transient timer is gone after a reboot, and the change would then stay for good.
  printf '[Unit]\nDescription=Undo an unconfirmed access change\nAfter=network.target\n[Service]\nType=oneshot\nExecStart=%s\n' \
    "$state/revert.sh" >"$revert_unit.service"
  printf '[Unit]\nDescription=Deadline for confirming an access change\n[Timer]\nOnActiveSec=%s\nAccuracySec=1s\n[Install]\nWantedBy=timers.target\n' \
    "$revert_after" >"$revert_unit.timer"
  if ! { systemctl daemon-reload && systemctl enable --quiet --now vps-revert.timer && systemctl is-active --quiet vps-revert.timer; }; then
    disarm
    rm -f "$state/pending"
    die "could not schedule the automatic revert; nothing changed"
  fi
}
ask_confirm() {
  echo "APPLIED: $1. It undoes itself in ${revert_after}."
  echo "Now, from a NEW terminal: ssh -p <port> ${deploy_user}@<host> 'sudo $(readlink -f "$0") confirm'"
}
snapshot_ssh() {
  rm -rf "$state/ssh.bak"
  mkdir -p "$state/ssh.bak"
  cp -a /etc/ssh/sshd_config.d/. "$state/ssh.bak/"
}
ssh_revert_body() {
  cat <<BODY
rm -f $dropin $portfile
cp -a $state/ssh.bak/. /etc/ssh/sshd_config.d/
$state/restart-ssh.sh
BODY
}
require_key_login_ready() {
  id "$deploy_user" >/dev/null 2>&1 || die "run prepare first"
  [[ -s "/home/$deploy_user/.ssh/authorized_keys" ]] || die "no authorized_keys for $deploy_user"
  sudo -n -u "$deploy_user" sudo -n true || die "$deploy_user cannot sudo; you would lose root"
}

case "${1:-}" in
  audit)
    echo "os: $PRETTY_NAME"
    echo "ssh: socket=$(systemctl is-active ssh.socket || true) service=$(systemctl is-active ssh.service || true) ports=$(ssh_ports | xargs)"
    sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication|allowusers) ' || true
    echo "firewall: $(ufw status 2>/dev/null | head -1 || echo 'ufw not installed')"
    echo "listening on non-loopback addresses:"
    ss -Hltun | awk '{ print $1, $5 }' | grep -Ev '(127\.|\[::1\])' | sort -u || true
    if command -v docker >/dev/null; then docker ps --format 'container {{.Names}} {{.Ports}}'; fi
    df -h / | tail -1
    ;;
  prepare)
    : "${DEPLOY_PUBKEY:?set DEPLOY_PUBKEY to one public key line}"
    ssh-keygen -l -f /dev/stdin <<<"$DEPLOY_PUBKEY" >/dev/null || die "DEPLOY_PUBKEY is not a public key"
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -q
    apt-get install -y -q ca-certificates curl gnupg sudo ufw unattended-upgrades jq
    id "$deploy_user" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$deploy_user"
    install -d -m 0700 -o "$deploy_user" -g "$deploy_user" "/home/$deploy_user/.ssh"
    touch "/home/$deploy_user/.ssh/authorized_keys"
    grep -qxF "$DEPLOY_PUBKEY" "/home/$deploy_user/.ssh/authorized_keys" || echo "$DEPLOY_PUBKEY" >>"/home/$deploy_user/.ssh/authorized_keys"
    chown "$deploy_user:$deploy_user" "/home/$deploy_user/.ssh/authorized_keys"
    chmod 0600 "/home/$deploy_user/.ssh/authorized_keys"
    # The account has no password, so sudo must not ask for one. Docker group membership is root-equivalent as well:
    # whoever holds this key is root on this host.
    echo "$deploy_user ALL=(ALL) NOPASSWD:ALL" >/etc/sudoers.d/90-vps-deploy
    chmod 0440 /etc/sudoers.d/90-vps-deploy
    visudo -cqf /etc/sudoers.d/90-vps-deploy || { rm -f /etc/sudoers.d/90-vps-deploy; die "sudoers check failed"; }
    printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' >/etc/apt/apt.conf.d/20auto-upgrades
    if [[ "${SKIP_DOCKER:-}" != 1 ]] && ! command -v docker >/dev/null; then
      install -d -m 0755 /etc/apt/keyrings
      curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
      echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" >/etc/apt/sources.list.d/docker.list
      apt-get update -q
      apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    fi
    if [[ "${SKIP_DOCKER:-}" != 1 ]]; then
      if [[ ! -e /etc/docker/daemon.json ]]; then
        # Docker's own rules run before UFW. These two settings make a port published without an address (a forgotten
        # "5432:5432") bind to loopback: "ip" for the default bridge, default-network-opts for new (Compose) networks.
        jq -n '{"log-driver": "json-file", "log-opts": {"max-size": "10m", "max-file": "5"}, "live-restore": true, "ip": "127.0.0.1",
          "default-network-opts": {"bridge": {"com.docker.network.bridge.host_binding_ipv4": "127.0.0.1"}}}' >/etc/docker/daemon.json
        systemctl restart docker
      else
        echo "NOTE: /etc/docker/daemon.json exists and was not changed; merge log-opts, ip and default-network-opts by hand"
      fi
      usermod -aG docker "$deploy_user"
    fi
    echo "prepared. Test now from a new terminal: ssh $deploy_user@<host> sudo -n true"
    ;;
  firewall)
    require_key_login_ready
    mapfile -t ports < <({ ssh_ports; session_port; } | grep -E '^[0-9]+$' | sort -un)
    ((${#ports[@]} > 0)) || die "cannot tell which port SSH uses"
    was=$(ufw status | awk '{ print $2; exit }')
    [[ "$was" == inactive ]] || die "ufw is already active; change rules one at a time"
    write_revert <<<"ufw --force disable"
    arm firewall
    for p in "${ports[@]}"; do ufw allow "$p/tcp" comment ssh >/dev/null; done
    ufw allow 80/tcp >/dev/null
    ufw allow 443/tcp >/dev/null
    ufw allow 443/udp >/dev/null
    ufw default deny incoming >/dev/null
    ufw default allow outgoing >/dev/null
    ufw --force enable >/dev/null
    ufw status numbered
    ask_confirm "UFW on (SSH ${ports[*]}, 80, 443)"
    ;;
  ssh)
    require_key_login_ready
    snapshot_ssh
    ssh_revert_body | write_revert
    arm ssh
    cat >"$dropin" <<CONF
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
X11Forwarding no
MaxAuthTries 4
CONF
    chmod 0644 "$dropin"
    if ! apply_sshd; then "$state/revert.sh"; die "sshd rejected the config; reverted"; fi
    effective=$(sshd -T)
    grep -qx 'passwordauthentication no' <<<"$effective" || { "$state/revert.sh"; die "another file overrides the setting; reverted"; }
    ask_confirm "key-only SSH, root login off"
    ;;
  add-port)
    port=${2:-}
    if ! [[ "$port" =~ ^[0-9]{4,5}$ ]] || ((port < 1024 || port > 65535)); then die "port must be 1024-65535"; fi
    require_key_login_ready
    mapfile -t ports < <({ ssh_ports; echo "$port"; } | sort -un)
    snapshot_ssh
    { ssh_revert_body; echo "ufw delete allow $port/tcp >/dev/null 2>&1 || true"; } | write_revert
    arm add-port
    printf 'Port %s\n' "${ports[@]}" >"$portfile"
    ufw allow "$port/tcp" comment ssh >/dev/null
    if ! apply_sshd; then "$state/revert.sh"; die "sshd rejected the config; reverted"; fi
    for p in "${ports[@]}"; do listening "$p" || { "$state/revert.sh"; die "nothing listens on $p; reverted"; }; done
    ask_confirm "SSH on ${ports[*]}. Open $port in the provider firewall too, then connect through it"
    ;;
  drop-port)
    port=${2:-}
    current=$(session_port)
    [[ "$current" =~ ^[0-9]+$ ]] || die "cannot tell which port this session uses"
    [[ "$current" != "$port" ]] || die "you are connected through $port; connect through the port that stays"
    mapfile -t ports < <(ssh_ports | grep -vx "$port")
    ((${#ports[@]} > 0)) || die "no port would be left"
    require_key_login_ready
    snapshot_ssh
    { ssh_revert_body; echo "ufw allow $port/tcp comment ssh >/dev/null"; } | write_revert
    arm drop-port
    printf 'Port %s\n' "${ports[@]}" >"$portfile"
    if ! apply_sshd; then "$state/revert.sh"; die "sshd rejected the config; reverted"; fi
    for p in "${ports[@]}"; do listening "$p" || { "$state/revert.sh"; die "nothing listens on $p; reverted"; }; done
    ufw delete allow "$port/tcp" >/dev/null 2>&1 || true
    ask_confirm "SSH only on ${ports[*]}"
    ;;
  confirm)
    [[ -e "$state/pending" ]] || die "nothing pending"
    [[ "${SUDO_USER:-}" == "$deploy_user" ]] || die "confirm must run with sudo in a new SSH session as $deploy_user; that is the proof that you can get in"
    # This SSH session must have started after the change was applied. The ancestor sshd process is the session.
    pid=$PPID session=""
    while ((pid > 1)); do
      case "$(cat "/proc/$pid/comm")" in sshd | sshd-session) session=$pid; break ;; esac
      pid=$(awk '/^PPid:/ { print $2 }' "/proc/$pid/status")
    done
    [[ -n "$session" ]] || die "not inside an SSH session"
    started=$(($(date +%s) - $(ps -o etimes= -p "$session")))
    ((started >= $(stat -c %Y "$state/pending"))) || die "this session is older than the change; open a new one"
    disarm
    echo "kept: $(cat "$state/pending")"
    rm -f "$state/pending" "$state/revert.sh"
    ;;
  revert)
    [[ -x "$state/revert.sh" ]] || die "nothing to revert"
    "$state/revert.sh"
    disarm
    rm -f "$state/revert.sh"
    echo reverted
    ;;
  *) sed -n '2,16p' "$0" >&2; exit 2 ;;
esac
