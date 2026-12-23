#!/usr/bin/env bash
# Restores the latest backup into a separate, temporary database and checks it. The live database is not touched.
set -euo pipefail
dir="${BACKUP_DIR:-/var/backups/titan}"; test_db=titan_recovery_test
file="${1:-$(ls -1 "$dir"/titan-*.dump 2>/dev/null | tail -1)}"
[[ -f "$file" ]] || { echo "There is no backup to test." >&2; exit 1; }
cd /
dropdb --if-exists "$test_db"
trap 'dropdb --if-exists "$test_db"' EXIT
createdb "$test_db"
start=$SECONDS
pg_restore --exit-on-error -d "$test_db" "$file"
counts="$(psql -v ON_ERROR_STOP=1 -qtA -d "$test_db" -c "select table_name || ' ' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name")"
diff <(echo "$counts") "$file.counts" || { echo "FAILED: the restored tables do not match the backup's own counts." >&2; exit 1; }
unprotected="$(psql -qtA -d "$test_db" -c "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace join information_schema.columns k on k.table_name = c.relname and k.table_schema = 'public' and k.column_name = 'tenant_id' where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity")"
[[ "$unprotected" == 0 ]] || { echo "FAILED: $unprotected restored tables have lost the separation between organisations." >&2; exit 1; }
echo "Recovery test passed: $(basename "$file"), $(echo "$counts" | wc -l) tables, $(echo "$counts" | awk '{n+=$2} END {print n}') rows, $((SECONDS - start)) seconds."
