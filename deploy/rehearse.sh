#!/usr/bin/env bash
# Rehearses the whole server on a throwaway Ubuntu 24.04 machine: setup, install, use, backup, disaster, recovery (Scenario K).
# It deletes the Titan database. NEVER run it on the real server.
set -euo pipefail
[[ "${TITAN_THROWAWAY_MACHINE:-}" == yes ]] || { echo "Only for a throwaway machine." >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"; release="$(readlink -f "$1")"; jar="$(mktemp)"; site=https://localhost
step() { echo; echo "##### $*"; current="$*"; }
trap 'code=$?; if [[ $code -ne 0 ]]; then echo "::error title=Rehearsal failed::Step: ${current:-start} (line $LINENO). $(journalctl -u titan -u titan-tick -n 8 --no-pager -o cat 2>/dev/null | tr "\n" " " | cut -c1-900)"; fi' EXIT
# Bash ignores a failing "! command" here, so checks that something must not work go through this.
refute() { if "$@"; then echo "This should not have worked: $*" >&2; return 1; fi; }
pg() { (cd / && runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qtA "$@"); }
api() { curl -fsSk -m 30 -b "$jar" -c "$jar" -H "Origin: $site" -H "Content-Type: application/json" "$@"; }
step "Set up the server, twice, to prove that repeating it is safe"
"$here/setup-server.sh" localhost; before="$(sha256sum /etc/titan/titan.env)"; "$here/setup-server.sh" localhost; [[ "$(sha256sum /etc/titan/titan.env)" == "$before" ]]
step "Install the release"
titan-install-release "$release"
step "The database and the app cannot be reached from outside"
ss -ltnH | awk '{print $4}' | { grep -E ':(5432|3000)$' || true; } | { grep -vE '^(127\.|\[::1\])' || true; } > /tmp/exposed; refute test -s /tmp/exposed
refute grep -rqs "$(sed -n 's/^CRON_SECRET=//p' /etc/titan/titan.env)" /etc/systemd/system
step "Create an organisation and sign in over HTTPS"
code="$(sed -n 's/^TITAN_SETUP_CODE=//p' /etc/titan/titan.env)"; password="rehearsal only password"
api -X POST "$site/api/v1/onboarding" -d "{\"kind\":\"create\",\"requireMfa\":false,\"setupCode\":\"$code\",\"organisation\":\"Rehearsal\",\"name\":\"Alice\",\"email\":\"alice@example.test\",\"password\":\"$password\"}" > /dev/null
api -X POST "$site/api/auth/sign-in/email" -d "{\"email\":\"alice@example.test\",\"password\":\"$password\"}" > /dev/null
save() { api -X PUT "$site/api/v1/records" -d "{\"collection\":\"actions\",\"data\":{\"id\":\"$1\",\"title\":\"$1\",\"owner\":\"Alice\",\"dueDate\":\"2026-01-05\",\"status\":\"Open\",\"priority\":\"High\"}}" > /dev/null; }
save kept-record
step "Background work runs by itself and the health check agrees"
systemctl start titan-tick.service; api "$site/api/health" | tee /dev/stderr | grep -q '"ok":true'
[[ "$(pg -d titan -c "select count(*) from notification")" -ge 1 ]]
systemctl is-active titan-tick.timer titan-backup.timer titan-recovery-test.timer
step "Back up, and prove that the backup restores"
systemctl start titan-backup.service; systemctl start titan-recovery-test.service; journalctl -u titan-recovery-test -n 5 --no-pager -o cat | tee /dev/stderr | grep -q "Recovery test passed"
dump="$(ls -1 /var/backups/titan/titan-*.dump | tail -1)"; [[ "$(stat -c %a "$dump")" == 600 ]]
step "The recovery test notices a damaged backup"
cp "$dump" /tmp/bad.dump; sed 's/^record .*/record 999/' "$dump.counts" > /tmp/bad.dump.counts; chown postgres /tmp/bad.dump*; cd /; refute runuser -u postgres -- /usr/local/sbin/titan-recovery-test /tmp/bad.dump
step "Lose everything: the database is dropped along with its role"
save lost-record
systemctl stop titan titan-tick.timer; (cd / && runuser -u postgres -- dropdb titan); pg -c "drop role titan_app"
step "Recover (Scenario K)"
started=$SECONDS; titan-restore "$dump" --yes; echo "Recovered in $((SECONDS - started)) seconds"
api "$site/api/v1/records" > /tmp/records.json; grep -q kept-record /tmp/records.json; refute grep -q lost-record /tmp/records.json
save after-recovery; systemctl start titan-tick.service; api "$site/api/health" | grep -q '"ok":true'
step "Update to a new release, keeping the data"
titan-install-release "$release"; api "$site/api/v1/records" | grep -q after-recovery
step "A release that does not start is undone"
mkdir -p /tmp/broken && tar -xzf "$release" -C /tmp/broken && echo 'process.exit(1)' > /tmp/broken/titan/server.js && tar -C /tmp/broken -czf /tmp/titan-broken.tar.gz titan && (cd /tmp && sha256sum titan-broken.tar.gz > titan-broken.tar.gz.sha256)
refute titan-install-release /tmp/titan-broken.tar.gz; api "$site/api/v1/records" | grep -q after-recovery
echo; echo "Memory used by Titan: $(( $(systemctl show titan -p MemoryCurrent --value) / 1048576 )) MB"
echo "::notice title=Rehearsal passed::Setup, HTTPS, background work, backup, disaster recovery, update and rollback all worked. Titan used $(( $(systemctl show titan -p MemoryCurrent --value) / 1048576 )) MB of memory."
