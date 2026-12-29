#!/usr/bin/env bash
# One private PostgreSQL schema and S3 bucket per run. Never uses the demo catalog.
set -euo pipefail
cd "$(dirname "$0")/.."
runid="qa$(date +%s)$$"
export STORAGE_ADDR="127.0.0.1:${STORAGE_PORT:-59001}"
export STORAGE_BUCKET="$runid"
export LISTEN="127.0.0.1:$((18080+$$%1000))"
export PIANO_TEST_URL="http://$LISTEN"
export PGPASSWORD="${DB_PASSWORD:-piano-local}"
export DATABASE_URL="postgres://piano@127.0.0.1:${DB_PORT:-54461}/piano?sslmode=disable&search_path=$runid"
sql() { docker compose exec -T db psql -U piano -d piano -v ON_ERROR_STOP=1 -c "$1"; }
export PIANO_TEST_LOG
PIANO_TEST_LOG=$(mktemp)
sql "CREATE SCHEMA $runid"
cleanup(){
  local failed=$?
  if [[ -n "${api:-}" ]]; then kill "$api" "$worker" 2>/dev/null || true; wait "$api" "$worker" || true; fi
  if [[ $failed != 0 ]]; then cat "$PIANO_TEST_LOG" >&2; fi
  unlink "$PIANO_TEST_LOG"
  .local/piano cleanup-test "$runid"
  sql "DROP SCHEMA $runid CASCADE" >/dev/null
}
trap cleanup EXIT
.local/piano seed
.local/piano worker &
worker=$!
PENDING_ALERT_AFTER=1s .local/piano serve >"$PIANO_TEST_LOG" 2>&1 &
api=$!
for attempt in {1..50}; do
  if curl --noproxy '*' -fs --max-time 2 "$PIANO_TEST_URL/ready" >/dev/null; then break; fi
  sleep .2
done
kill -0 "$worker" "$api"
curl --noproxy '*' -fsS "$PIANO_TEST_URL/ready"
case "$1" in
  integration)
    TEST_DATABASE_URL="$DATABASE_URL" go test -count=1 -race ./internal/market ./internal/reconcile
    go test -count=1 -v ./tests/api ;;
  e2e) npm --prefix web run e2e -- "${@:2}" ;;
  *) exit 2 ;;
esac
