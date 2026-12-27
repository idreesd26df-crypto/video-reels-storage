#!/usr/bin/env bash
# Runs the migration and role tests on a throwaway local Postgres 16 (made-up users only).
set -euo pipefail
BIN=${PG_BIN:-/usr/lib/postgresql/16/bin}
DIR=$(mktemp -d)
ROOT=$(cd "$(dirname "$0")/.." && pwd)
chown postgres "$DIR" 2>/dev/null || true
run() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p 55433 -k $DIR' -l $DIR/log start >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop >/dev/null"; rm -rf "$DIR"' EXIT
sleep 2
cp "$ROOT"/supabase/tests/*.sql "$ROOT"/supabase/migrations/*.sql "$DIR"/ && chmod 644 "$DIR"/*.sql
MIGS=""; for m in "$ROOT"/supabase/migrations/*.sql; do MIGS="$MIGS -f $DIR/$(basename "$m")"; done
run "psql -h $DIR -p 55433 -q -v ON_ERROR_STOP=1 -f $DIR/auth_stub.sql $MIGS"
echo "MIGRATION OK"
# The newest migration must be safe to run a second time (people re-run it when unsure)
LAST=$(ls "$ROOT"/supabase/migrations/*.sql | tail -1)
run "psql -h $DIR -p 55433 -q -v ON_ERROR_STOP=1 -f $DIR/$(basename "$LAST")"
echo "NEWEST MIGRATION RUNS TWICE OK"
run "psql -h $DIR -p 55433 -q -f $DIR/rls_test.sql" 2>&1
