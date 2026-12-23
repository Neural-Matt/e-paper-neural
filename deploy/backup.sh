#!/usr/bin/env bash
# Backs up the database, uploaded files included. Runs as postgres, every 6 hours.
# Each backup has a list of row counts taken at the same instant, so a restore can be checked against it.
set -euo pipefail
umask 077
dir="${BACKUP_DIR:-/var/backups/titan}"; keep_days="${BACKUP_KEEP_DAYS:-7}"; database="${TITAN_DATABASE:-titan}"
[[ -r /etc/titan/backup.env ]] && . /etc/titan/backup.env
stamp="$(date -u +%Y%m%dT%H%M%SZ)"; file="$dir/titan-$stamp.dump"
# A full disk would stop the database itself, so stop here instead.
last="$(find "$dir" -maxdepth 1 -name 'titan-*.dump' -printf '%T@ %k\n' | sort -n | tail -1 | cut -d" " -f2)"
(( $(df --output=avail -k "$dir" | tail -1) > 2 * ${last:-0} + 1048576 )) || { echo "Not enough free disk space for a backup." >&2; exit 1; }
export DUMP_FILE="$file.partial" DUMP_DB="$database"
trap 'rm -f "$file.partial" "$file.counts.partial"' EXIT
cd /
psql -v ON_ERROR_STOP=1 -qtA -d "$database" > "$file.counts.partial" <<'SQL'
begin isolation level repeatable read;
select pg_export_snapshot() as snap \gset
\setenv SNAP :snap
\! pg_dump -Fc --snapshot="$SNAP" -f "$DUMP_FILE" "$DUMP_DB" || rm -f "$DUMP_FILE"
select table_name || ' ' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', table_name), false, true, '')))[1]::text
from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name;
commit;
SQL
[[ -s "$file.partial" && -s "$file.counts.partial" ]] || { echo "The backup failed." >&2; exit 1; }
pg_restore --list "$file.partial" > /dev/null
mv "$file.counts.partial" "$file.counts"; mv "$file.partial" "$file"
echo "Saved $file ($(du -h "$file" | cut -f1))"
if [[ -n "${BACKUP_REMOTE:-}" && -n "${BACKUP_PUBLIC_KEY:-}" ]]; then
  tar -C "$dir" -cf - "$(basename "$file")" "$(basename "$file").counts" | age -r "$BACKUP_PUBLIC_KEY" | rclone rcat --config /etc/titan/rclone.conf "$BACKUP_REMOTE/titan-$stamp.tar.age"
  echo "Copied off this server, encrypted."
else
  echo "WARNING: this backup exists only on this server. Set up /etc/titan/backup.env." >&2
fi
# Old copies go only after a new one is safely made.
find "$dir" -maxdepth 1 -name 'titan-*.dump*' -mtime "+$keep_days" -delete
