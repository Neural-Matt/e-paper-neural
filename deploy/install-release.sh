#!/usr/bin/env bash
# Installs a release file. Backs up first, and goes back to the previous version if the new one does not start.
# Usage: sudo titan-install-release titan-VERSION.tar.gz   (with its .sha256 file beside it)
set -euo pipefail
file="$(readlink -f "${1:?Usage: titan-install-release FILE.tar.gz}")"
[[ $EUID -eq 0 ]] || { echo "Run this with sudo." >&2; exit 1; }
(cd "$(dirname "$file")" && sha256sum -c --quiet "$(basename "$file").sha256")
previous="$(readlink -f /opt/titan/current || true)"; release="/opt/titan/releases/$(date -u +%Y%m%d%H%M%S)"
mkdir "$release"
tar -xzf "$file" -C "$release" --strip-components=1 --no-same-owner
[[ -x "$release/bin/node" && -f "$release/server.js" ]] || { rm -rf "$release"; echo "That is not a Titan release." >&2; exit 1; }
# Pages are cached here while running; the rest of the release stays read-only to the app.
install -d -o titan -g titan /var/cache/titan; rm -rf "$release/.next/cache"; ln -s /var/cache/titan "$release/.next/cache"
if [[ -d "$previous" ]]; then echo "== Backup"; (cd / && runuser -u postgres -- /usr/local/sbin/titan-backup); fi
echo "== Database changes"
(cd "$release" && set -a && . /etc/titan/titan.env && set +a && runuser -u titan --preserve-environment -- "$release/bin/node" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --conditions=react-server scripts/migrate.mts)
echo "== Start"
use() { ln -sfn "$1" /opt/titan/current.new && mv -T /opt/titan/current.new /opt/titan/current && systemctl restart titan.service; }
healthy() { for _ in $(seq 40); do curl -fs -m 3 -o /dev/null http://127.0.0.1:3000/sign-in && return 0; sleep 1; done; return 1; }
use "$release"
if ! healthy; then
  journalctl -u titan.service -n 30 --no-pager >&2
  # Database changes only ever add things, so the previous version still works with them.
  if [[ ! -d "$previous" ]]; then echo "Titan did not start." >&2; exit 1; fi
  use "$previous"
  if healthy; then echo "The new version did not start, so the previous one is running again." >&2; else echo "Neither the new version nor the previous one started. See: journalctl -u titan" >&2; fi
  exit 1
fi
systemctl start titan-tick.service || echo "The background work did not run. See: journalctl -u titan-tick" >&2
ls -1d /opt/titan/releases/* | head -n -3 | while read -r old; do [[ "$old" == "$previous" ]] || rm -rf "$old"; done
echo "Titan $(cat "$release/VERSION") is running."
