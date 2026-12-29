#!/usr/bin/env bash
# Read-only against the source stack. Restore and run only a private scratch copy.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
usage() { echo "Usage: $0 [--from .local/backups/pilot.XXXXXXXX]" >&2; exit 2; }
fail() { echo "$*" >&2; exit 1; }
[[ $# == 0 || ( $# == 2 && $1 == --from ) ]] || usage
for cmd in docker tar sha256sum curl python3 jq; do command -v "$cmd" >/dev/null || fail "Missing: $cmd"; done
gateway=${VERSITYGW:-.local/versitygw}
[[ -x $gateway ]] || fail "Set VERSITYGW to the host versitygw executable"
db() { docker compose exec -T db "$@"; }
query() { db psql -X -qAt -v ON_ERROR_STOP=1 -U piano -d "$@"; }

# Per-table copies use canonical JSON and deterministic ordering, independent
# of the order in which pg_restore loaded the rows. No user data is printed.
digest() {
    query "$1" <<'SQL' | sha256sum
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT format('SELECT %L; COPY (SELECT to_jsonb(t)::text AS row FROM public.%I t ORDER BY to_jsonb(t)::text COLLATE "C") TO STDOUT;', tablename, tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
SELECT format('SELECT %L, last_value, is_called FROM public.%I;', sequencename, sequencename)
FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename
\gexec
COMMIT;
SQL
}

manifest() {
    (cd "$1" && find data meta -type f -print0 | LC_ALL=C sort -z | xargs -0r sha256sum)
}

db_addr=$(docker compose port db 5432)
[[ $db_addr == 127.0.0.1:* ]] || fail "Expected a local Compose database"
mkdir -p .local/backups
scratch=$(mktemp -d "$PWD/.local/rehearsal.XXXXXXXX")
tempdb="piano_check_${scratch##*.}"
created=0
api_pid=
s3_pid=
stop() {
    if [[ -n $1 ]]; then
        kill -TERM "$1" 2>/dev/null || true
        wait "$1" 2>/dev/null || true
    fi
}
cleanup() {
    stop "$api_pid"
    stop "$s3_pid"
    if ((created)); then
        db dropdb -U piano "$tempdb" || echo "Check temporary DB $tempdb" >&2
    fi
    # Only the private directory just created by mktemp. Archives are retained.
    [[ $scratch == "$PWD/.local/rehearsal."* ]] && rm -rf -- "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

if (($# == 0)); then
    [[ -x .local/piano && -s web/dist/index.html ]] || fail "Build the API and web client first"
    [[ $(query piano -c "SELECT count(*) FROM scores WHERE state='processing'") == 0 ]] ||
        fail "Wait for pending uploads before taking a snapshot"
    [[ $(query piano -c "SELECT count(*) FROM scores WHERE state='published'") != 0 ]] ||
        fail "Load a test edition first"
    snapshot=$(mktemp -d "$PWD/.local/backups/pilot.XXXXXXXX")
    echo "Snapshot: $snapshot"
    digest piano > "$snapshot/tables.sha256"
    db pg_dump -Fc -U piano -d piano > "$snapshot/db.dump"

    case ${STORAGE_SOURCE:-host} in
        host) src=.local ;;
        compose)
            src="$scratch/source"
            mkdir "$src"
            docker compose cp storage:/storage/. "$src" ;;
        *) fail "STORAGE_SOURCE must be host or compose" ;;
    esac
    manifest "$src" > "$snapshot/objects.sha256"
    [[ -s $snapshot/objects.sha256 ]] || fail "No objects to restore"
    tar -C "$src" -cf "$snapshot/objects.tar" data meta
    tar -cf "$snapshot/release.tar" .local/piano web/dist
    digest piano | cmp - "$snapshot/tables.sha256" || fail "Source changed during backup"
    (cd "$snapshot" && sha256sum db.dump objects.tar release.tar tables.sha256 objects.sha256 > SHA256SUMS)
else
    snapshot=$(realpath "$2")
    [[ $snapshot == "$PWD/.local/backups/pilot."* ]] || usage
fi

(cd "$snapshot" && sha256sum --strict -c SHA256SUMS)
mkdir "$scratch"/{storage,stable,candidate}
tar -xf "$snapshot/objects.tar" -C "$scratch/storage"
tar -xf "$snapshot/release.tar" -C "$scratch/stable"
manifest "$scratch/storage" | cmp - "$snapshot/objects.sha256"
db createdb -U piano -T template0 "$tempdb"
created=1
db pg_restore -U piano -d "$tempdb" --no-owner --exit-on-error < "$snapshot/db.dump"
digest "$tempdb" | cmp - "$snapshot/tables.sha256"
# A complete archive can still be the wrong archive for this database.
query "$tempdb" -c "SELECT DISTINCT prefix FROM scores WHERE pages>0" > "$scratch/editions"
while read -r prefix; do
    [[ $prefix =~ ^(demo|uploads)/[a-zA-Z0-9-]+$ ]] || fail "Unexpected storage prefix"
    for file in score.pdf score.mid preview.png preview.json full.json; do
        [[ -s $scratch/storage/data/${STORAGE_BUCKET:-scores}/$prefix/$file ]] ||
            fail "Missing $file for a restored edition"
    done
done < "$scratch/editions"
editions=$(query "$tempdb" -c "SELECT count(*) FROM scores WHERE state='published'")
# The public catalog groups arrangements. Older snapshots predate that column.
total=$(query "$tempdb" -c "SELECT count(DISTINCT COALESCE(to_jsonb(w)->>'arrangement_of', w.id))
    FROM scores s JOIN works w ON w.id=s.work_id WHERE s.state='published'")
echo "Verified $(wc -l < "$snapshot/objects.sha256") files, $editions published scores ($total catalog entries) and all public tables/sequences"

# Bind new services to private ports. Use separate credentials for restored S3.
free_addr() {
    python3 -c 'import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1",0))
    print("127.0.0.1:%s"%sock.getsockname()[1])'
}
storage=$(free_addr)
secret=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
ROOT_ACCESS_KEY_ID=piano ROOT_SECRET_ACCESS_KEY="$secret" \
    "$gateway" --quiet --port "$storage" posix --sidecar "$scratch/storage/meta" "$scratch/storage/data" \
    > "$scratch/objects.log" 2>&1 &
s3_pid=$!
cp "${CANDIDATE_BIN:-$scratch/stable/.local/piano}" "$scratch/candidate/piano"

start() {
    local release=$1
    ln -s "$release" "$scratch/next"
    mv -Tf "$scratch/next" "$scratch/current"
    local addr
    addr=$(free_addr)
    base="http://$addr"
    PGPASSWORD="${DB_PASSWORD:-piano-local}" DATABASE_URL="postgres://piano@$db_addr/$tempdb?sslmode=disable" \
        STORAGE_ADDR="$storage" STORAGE_USER=piano STORAGE_PASSWORD="$secret" STORAGE_TLS=false \
        WEB_ROOT="$scratch/current/web/dist" LISTEN="$addr" \
        "$scratch/current/$2" serve > "$scratch/api.log" 2>&1 &
    api_pid=$!
    for _ in {1..100}; do
        if kill -0 "$s3_pid" "$api_pid" 2>/dev/null &&
            curl --noproxy '*' -fs --max-time 1 "$base/ready" | jq -e '.ok == true' >/dev/null; then
            return
        fi
        sleep 0.1
    done
    fail "Could not start the isolated $release services"
}
get() { curl --noproxy '*' -fsS --max-time 5 "$base$1"; }
smoke() {
    get / | cmp - "$scratch/stable/web/dist/index.html"
    get /api/scores > "$scratch/catalog.json"
    local id
    id=$(jq -er --argjson count "$total" 'select(.total == $count) | .items[0].id | strings' "$scratch/catalog.json")
    get "/api/media/$id/preview.json" | jq -e '.durationMs > 0 and (.events | length > 0)' >/dev/null
}

start stable .local/piano
smoke
stop "$api_pid"; api_pid=
# Deliberately omit the candidate's web bundle. The Go API can be healthy
# while the storefront is down. Revert both components together and recheck.
start candidate piano
[[ $(curl --noproxy '*' -sS --max-time 5 -o /dev/null -w '%{http_code}' "$base/") == 503 ]] ||
    fail "Expected a missing web bundle to fail the client check"
stop "$api_pid"; api_pid=
start stable .local/piano
smoke
digest "$tempdb" | cmp - "$snapshot/tables.sha256"
echo "Rollback verified: /ready, storefront, catalog, S3 preview and database hashes"
