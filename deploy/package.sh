#!/usr/bin/env bash
# Builds titan-<version>.tar.gz: the app, its migrations, the server scripts and the exact Node.js it was built with.
# Run on Linux x64 (GitHub does this), never on the small server.
set -euo pipefail
cd "$(dirname "$0")/.."
version="${1:?Usage: deploy/package.sh VERSION}"
[[ "$version" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Use letters, numbers, dots and dashes in the version." >&2; exit 1; }
TITAN_STANDALONE=true npx next build
out=dist/titan
rm -rf dist && mkdir -p "$out"
cp -a .next/standalone/. "$out/"
mkdir -p "$out/.next" "$out/src/server" "$out/bin"
cp -a .next/static "$out/.next/static"
cp -a public "$out/public" 2>/dev/null || true
cp -a db scripts deploy "$out/"
cp -a src/server/db "$out/src/server/"
# The migration script runs outside the bundle, so it needs its two packages in full.
node deploy/copy-packages.mjs "$out" pg server-only
cp "$(command -v node)" "$out/bin/node"
find "$out" -maxdepth 1 -name ".env*" -delete
echo "$version" > "$out/VERSION"
tar -C dist -czf "dist/titan-$version.tar.gz" titan
(cd dist && sha256sum "titan-$version.tar.gz" > "titan-$version.tar.gz.sha256")
rm -rf "$out"
ls -lh dist
