#!/usr/bin/env bash
# Downloads a published release from GitHub and installs it. Usage: sudo titan-update [VERSION]
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Run this with sudo." >&2; exit 1; }
repo="${TITAN_REPO:-Neural-Matt/e-paper-neural}"; version="${1:-}"
if [[ -z "$version" ]]; then version="$(curl -fsSL -o /dev/null -w '%{url_effective}' "https://github.com/$repo/releases/latest" | sed -n 's#.*/releases/tag/##p')"; fi
[[ "$version" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "No published release was found." >&2; exit 1; }
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
for f in "titan-$version.tar.gz" "titan-$version.tar.gz.sha256"; do curl -fsSL -o "$work/$f" "https://github.com/$repo/releases/download/$version/$f"; done
/usr/local/sbin/titan-install-release "$work/titan-$version.tar.gz"
