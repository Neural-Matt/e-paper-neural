#!/usr/bin/env bash
# Prepares a fresh Ubuntu 24.04 server. Safe to run again: it never replaces existing secrets or data.
# Usage: sudo ./setup-server.sh titan.example.com
set -euo pipefail
domain="${1:?Usage: setup-server.sh DOMAIN}"
[[ $EUID -eq 0 ]] || { echo "Run this with sudo." >&2; exit 1; }
[[ "$domain" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "That is not a domain name." >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"
export DEBIAN_FRONTEND=noninteractive

echo "== Packages"
apt-get update -q
apt-get install -y -q postgresql caddy ufw unattended-upgrades age rclone curl openssl

echo "== Swap (this server has little memory)"
# Linode servers come with about 500 MB, which is not enough on its own.
if [[ ! -f /swapfile && "$(free -m | awk '/^Swap/ {print $2}')" -lt 1500 ]]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== Firewall: SSH and web only"
# Whatever port SSH uses here stays open, so nobody is locked out.
ssh_ports="$(sshd -T 2>/dev/null | awk '$1 == "port" {print $2}' || true)"
for port in ${ssh_ports:-22}; do ufw allow "$port/tcp" >/dev/null; done
ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw --force enable

echo "== Account and folders"
id titan >/dev/null 2>&1 || useradd --system --home-dir /opt/titan --shell /usr/sbin/nologin titan
install -d -o root -g root -m 755 /opt/titan /opt/titan/releases
install -d -o root -g titan -m 750 /etc/titan
install -d -o postgres -g postgres -m 700 /var/backups/titan

echo "== Database: reachable only from this server, with no password to leak"
cat > "/etc/postgresql/$(ls /etc/postgresql | sort -V | tail -1)/main/conf.d/titan.conf" <<'CONF'
listen_addresses = ''
shared_buffers = 128MB
effective_cache_size = 384MB
work_mem = 4MB
maintenance_work_mem = 48MB
max_connections = 30
CONF
systemctl restart postgresql
as_pg() { (cd / && runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qtA "$@"); }
[[ "$(as_pg -c "select 1 from pg_roles where rolname = 'titan'")" == 1 ]] || as_pg -c "create role titan login createrole"
[[ "$(as_pg -c "select 1 from pg_database where datname = 'titan'")" == 1 ]] || as_pg -c "create database titan owner titan"
as_pg -c "revoke all on database titan from public"

echo "== Settings"
# Every backup holds the uploaded files too, so they may take only a small share of the disk.
storage="$(( $(df --output=size -BM / | tail -1 | tr -dc 0-9) / 50 ))"; (( storage > 300 )) || storage=300; (( storage < 2048 )) || storage=2048
if [[ ! -f /etc/titan/titan.env ]]; then
  (umask 027; cat > /etc/titan/titan.env <<ENV
# Titan's settings. After a change: sudo systemctl restart titan
NODE_ENV=production
HOSTNAME=127.0.0.1
PORT=3000
APP_URL=https://$domain
DATABASE_URL=postgresql://titan@/titan?host=/var/run/postgresql
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
TITAN_ENCRYPTION_KEY=$(openssl rand -hex 32)
CRON_SECRET=$(openssl rand -hex 32)
# Whoever has this code can create an organisation at /setup. Empty it once yours exists.
TITAN_SETUP_CODE=$(openssl rand -hex 12)
TITAN_STORAGE_MB=$storage
# Email. Linode often blocks the usual email ports, so Resend (which uses the web port) is the simplest choice.
RESEND_API_KEY=
NOTIFY_FROM=
# AI, optional. Any provider with an OpenAI-compatible address.
AI_BASE_URL=
AI_MODEL=
AI_API_KEY=
ENV
  )
  chown root:titan /etc/titan/titan.env; chmod 640 /etc/titan/titan.env
fi
# Running this again with another domain moves Titan to it.
sed -i "s#^APP_URL=.*#APP_URL=https://$domain#" /etc/titan/titan.env
if [[ ! -f /etc/titan/backup.env ]]; then
  cat > /etc/titan/backup.env <<'ENV'
# Copies of the backups away from this server. Both are needed.
# BACKUP_REMOTE: an rclone destination, such as linode:titan-backups (set up with: sudo rclone config --config /etc/titan/rclone.conf)
BACKUP_REMOTE=
# BACKUP_PUBLIC_KEY: starts with age1. Make the pair on your OWN computer with age-keygen, and never put the private half here.
BACKUP_PUBLIC_KEY=
ENV
  chown root:postgres /etc/titan/backup.env; chmod 640 /etc/titan/backup.env
fi
chmod 751 /etc/titan

echo "== Services"
install -m 644 "$here"/systemd/* /etc/systemd/system/
for tool in backup restore recovery-test install-release update; do install -m 755 "$here/$tool.sh" "/usr/local/sbin/titan-$tool"; done
sed "s/__DOMAIN__/$domain/" "$here/Caddyfile" > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable -q caddy titan.service
systemctl restart caddy
systemctl enable -q --now titan-tick.timer titan-backup.timer titan-recovery-test.timer
if [[ -e /opt/titan/current ]]; then systemctl restart titan.service; fi
echo "Done. Next: sudo titan-update"
