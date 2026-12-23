#!/usr/bin/env bash
# Replaces the live database with a backup. The current database is kept, renamed, so this can be undone.
# Usage: sudo titan-restore /var/backups/titan/titan-....dump --yes
set -euo pipefail
file="${1:?Usage: titan-restore FILE.dump --yes}"
[[ $EUID -eq 0 ]] || { echo "Run this with sudo." >&2; exit 1; }
file="$(readlink -f "$file")"; [[ -f "$file" ]] || { echo "There is no such file." >&2; exit 1; }
[[ "${2:-}" == "--yes" ]] || { echo "This replaces the live data with $(basename "$file"). Add --yes to go ahead." >&2; exit 1; }
pg() { (cd / && runuser -u postgres -- "$@"); }
pg pg_restore --list "$file" > /dev/null || { echo "That file is not a readable backup." >&2; exit 1; }
# On a new server the restricted role does not exist until this point.
pg psql -v ON_ERROR_STOP=1 -q <<'SQL'
do $$ begin if not exists (select 1 from pg_roles where rolname = 'titan_app') then create role titan_app nologin; end if; end $$;
grant titan_app to titan with admin option;
SQL
pg dropdb --if-exists titan_restoring
pg createdb -O titan titan_restoring
pg pg_restore --exit-on-error -d titan_restoring "$file"
pg psql -q -c "revoke all on database titan_restoring from public"
# Only now, with a complete copy ready, is the live database swapped out.
systemctl stop titan-tick.timer titan.service
old="titan_before_$(date -u +%Y%m%d%H%M%S)"
if [[ "$(pg psql -qtA -c "select 1 from pg_database where datname = 'titan'")" == 1 ]]; then
  pg psql -q -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'titan'" > /dev/null
  pg psql -v ON_ERROR_STOP=1 -q -c "alter database titan rename to $old"
  echo "The previous database is kept as $old. Delete it when you are sure: sudo -u postgres dropdb $old"
fi
pg psql -v ON_ERROR_STOP=1 -q -c "alter database titan_restoring rename to titan"
systemctl start titan.service titan-tick.timer
for _ in $(seq 30); do curl -fs -m 3 -o /dev/null http://127.0.0.1:3000/sign-in && { echo "Restored, and Titan is running."; exit 0; }; sleep 1; done
echo "Restored, but Titan did not start. See: journalctl -u titan" >&2; exit 1
