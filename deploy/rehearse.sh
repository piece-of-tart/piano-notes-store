#!/usr/bin/env bash
# Read-only against the source stack. Restore and run only a private scratch copy.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
source deploy/test-nginx.sh
unset PIANO_LISTEN_FILE
usage() { echo "Usage: $0 [--temporary | --from .local/backups/pilot.XXXXXXXX]" >&2; exit 2; }
fail() { echo "$*" >&2; exit 1; }
[[ $# == 0 || ( $# == 1 && $1 == --temporary ) || ( $# == 2 && $1 == --from ) ]] || usage
for cmd in docker tar sha256sum curl python3 jq; do command -v "$cmd" >/dev/null || fail "Missing: $cmd"; done
gateway=${VERSITYGW:-.local/versitygw}
[[ -x $gateway ]] || fail "Set VERSITYGW to the host versitygw executable"
programs=(.local/bin/{api,worker,migrate,seed,admin})
verify_release() {
    local file
    for file in "${programs[@]}"; do
        [[ -x $1/$file ]] || fail "Missing release executable: $file"
    done
    [[ -s $1/web/dist/index.html && -s $1/deploy/nginx/nginx.conf ]] ||
        fail "Missing web build or nginx configuration"
}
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
mkdir -p .local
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
    stop_nginx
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

if [[ ${1:-} != --from ]]; then
    verify_release "$PWD"
    [[ $(query piano -c "SELECT count(*) FROM scores WHERE state='processing'") == 0 ]] ||
        fail "Wait for pending uploads before taking a snapshot"
    [[ $(query piano -c "SELECT count(*) FROM scores WHERE state='published'") != 0 ]] ||
        fail "Load a test edition first"
    [[ $(query piano -c "SELECT count(*) FROM media_assets
        WHERE status IN ('pending','processing') AND deleted_at IS NULL") == 0 ]] ||
        fail "Wait for pending images before taking a snapshot"
    if [[ ${1:-} == --temporary ]]; then
        snapshot=$(mktemp -d "$scratch/pilot.XXXXXXXX")
    else
        mkdir -p .local/backups
        snapshot=$(mktemp -d "$PWD/.local/backups/pilot.XXXXXXXX")
    fi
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
    mkdir -p "$scratch/release/deploy/nginx"
    cp "${NGINX_MIME_TYPES:-/etc/nginx/mime.types}" "$scratch/release/deploy/nginx/mime.types"
    tar -cf "$snapshot/release.tar" "${programs[@]}" web/dist deploy/nginx/nginx.conf \
        -C "$scratch/release" deploy/nginx/mime.types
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
legacy=0
if [[ -x $scratch/stable/.local/piano ]]; then
    # A pre-split snapshot runs the original server and its embedded router.
    legacy=1
    binary=.local/piano
else
    verify_release "$scratch/stable"
    binary=.local/bin/api
fi
manifest "$scratch/storage" | cmp - "$snapshot/objects.sha256"
db createdb -U piano -T template0 "$tempdb"
created=1
db pg_restore -U piano -d "$tempdb" --no-owner --no-privileges --exit-on-error < "$snapshot/db.dump"
digest "$tempdb" | cmp - "$snapshot/tables.sha256"
# A complete archive can still be the wrong archive for this database.
bucket="$scratch/storage/data/${STORAGE_BUCKET:-scores}"
query "$tempdb" -c "SELECT DISTINCT prefix FROM scores WHERE pages>0" > "$scratch/editions"
while read -r prefix; do
    [[ $prefix =~ ^(demo|uploads)/[a-zA-Z0-9-]+$ ]] || fail "Unexpected storage prefix"
    for file in score.pdf score.mid preview.png preview.json full.json; do
        [[ -s $bucket/$prefix/$file ]] ||
            fail "Missing $file for a restored edition"
    done
done < "$scratch/editions"

# Older snapshots predate the image library. When present, check the hashes
# recorded at ingestion, independently of the archive's own manifest.
image_id=
if (( !legacy )); then
    query "$tempdb" -c "SELECT original_key, checksum FROM media_assets
        UNION ALL SELECT object_key, checksum FROM media_variants" > "$scratch/assets"
    while IFS='|' read -r key checksum; do
        [[ $key =~ ^assets/[a-zA-Z0-9-]+/(original|(thumbnail|small|medium|large)\.webp)$ &&
           $checksum =~ ^[0-9a-f]{64}$ ]] || fail "Invalid image metadata"
        printf '%s  %s\n' "$checksum" "$key"
    done < "$scratch/assets" > "$scratch/assets.sha256"
    if [[ -s $scratch/assets.sha256 ]]; then
        (cd "$bucket" && sha256sum --strict --quiet -c "$scratch/assets.sha256")
    fi
    [[ $(query "$tempdb" -c "SELECT count(*) FROM media_assets a WHERE status='ready'
        AND (SELECT count(*) FROM media_variants WHERE asset_id=a.id) <> 4") == 0 ]] ||
        fail "Ready image with missing variants"
    image_id=$(query "$tempdb" -c "SELECT id FROM media_assets
        WHERE status='ready' AND deleted_at IS NULL ORDER BY id LIMIT 1")
    if [[ -n $image_id ]]; then
        [[ $image_id =~ ^[0-9]+$ ]] || fail "Unexpected image id"
        image_key=$(query "$tempdb" -c "SELECT object_key FROM media_variants
            WHERE asset_id=$image_id AND name='small'")
        [[ -n $image_key ]] || fail "Ready image has no small variant"
    fi
    query "$tempdb" -c "SELECT json_build_object('slug', slug, 'revision', revision, 'body', body)
        FROM editorial_entries WHERE kind='article' AND NOT archived ORDER BY slug LIMIT 1" > "$scratch/article.json"
fi
if [[ ${1:-} == --temporary && ( -z $image_id || ! -s $scratch/article.json ) ]]; then
    fail "Expected a public image and article in the seeded catalog"
fi
private_id=$(query "$tempdb" -c "SELECT id FROM scores WHERE price>0 AND state='published' ORDER BY id LIMIT 1")
editions=$(query "$tempdb" -c "SELECT count(*) FROM scores WHERE state='published'")
# The public catalog groups arrangements. Older snapshots predate that column.
total=$(query "$tempdb" -c "SELECT count(DISTINCT COALESCE(to_jsonb(w)->>'arrangement_of', w.id))
    FROM scores s JOIN works w ON w.id=s.work_id WHERE s.state='published'")
echo "Verified $(wc -l < "$snapshot/objects.sha256") files, $editions published scores ($total catalog entries) and all public tables/sequences"

# Bind new services to private ports. Use separate credentials for restored S3.
storage=$(free_addr)
secret=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
ROOT_ACCESS_KEY_ID=piano ROOT_SECRET_ACCESS_KEY="$secret" \
    "$gateway" --quiet --health /health --port "$storage" posix --sidecar "$scratch/storage/meta" "$scratch/storage/data" \
    > "$scratch/objects.log" 2>&1 &
s3_pid=$!
for _ in {1..100}; do
    kill -0 "$s3_pid" 2>/dev/null || break
    if curl --noproxy '*' -fs --max-time 1 "http://$storage/health" >/dev/null; then break; fi
    sleep 0.1
done
kill -0 "$s3_pid" || fail "Could not start the restored object store"
curl --noproxy '*' -fsS --max-time 2 "http://$storage/health" >/dev/null

# A failed update must be recoverable without a rebuild or another migration.
# Do not run seed, migrations or the background workers against the restored DB.
mkdir -p "$scratch/candidate/$(dirname "$binary")"
cp "${CANDIDATE_BIN:-$scratch/stable/$binary}" "$scratch/candidate/$binary"

start() {
    local release=$1 addr
    local args=()
    if ((legacy)); then args=(serve); fi
    ln -s "$release" "$scratch/next"
    mv -Tf "$scratch/next" "$scratch/current"
    addr=$(free_addr)
    APP_ENV=test PGPASSWORD="${DB_PASSWORD:-piano-local}" DATABASE_URL="postgres://piano@$db_addr/$tempdb?sslmode=disable" \
        STORAGE_ADDR="$storage" STORAGE_USER=piano STORAGE_PASSWORD="$secret" STORAGE_TLS=false \
        STORAGE_REGION=us-east-1 SIM_SECRET="$secret" WEB_ROOT="$scratch/current/web/dist" LISTEN="$addr" \
        "$scratch/current/$binary" "${args[@]}" > "$scratch/api.log" 2>&1 &
    api_pid=$!
    for _ in {1..100}; do
        kill -0 "$s3_pid" 2>/dev/null && kill -0 "$api_pid" 2>/dev/null || break
        if curl --noproxy '*' -fs --max-time 1 "http://$addr/ready" | jq -e '.ok == true' >/dev/null; then
            if ((legacy)); then
                base="http://$addr"
            else
                start_nginx "$addr" "$scratch/current/web/dist" "$scratch/stable/deploy/nginx" \
                    "$(mktemp -d "$scratch/nginx.XXXXXXXX")"
                base=$web_url
            fi
            return
        fi
        sleep 0.1
    done
    cat "$scratch/api.log" >&2
    fail "Could not start the isolated $release services"
}
stop_release() {
    stop_nginx
    stop "$api_pid"
    api_pid=
}
get() { curl --noproxy '*' -fsS --max-time 5 "$base$1"; }
status() { curl --noproxy '*' -sS --max-time 5 -o /dev/null -w '%{http_code}' "$base$1"; }
smoke() {
    if ((legacy)); then
        get / | cmp - "$scratch/stable/web/dist/index.html"
    else
        check_web "$scratch/stable/web/dist"
    fi
    get /api/scores > "$scratch/catalog.json"
    local id
    id=$(jq -er --argjson count "$total" 'select(.total == $count) | .items[0].id | strings' "$scratch/catalog.json")
    get "/api/media/$id/preview.json" | jq -e '.durationMs > 0 and (.events | length > 0)' >/dev/null
    if [[ -n $private_id ]]; then
        [[ $(status "/api/media/$private_id/full.json") == 403 ]] || fail "Paid edition accessible without login"
    fi
    if [[ -n $image_id ]]; then
        get "/media/images/$image_id/small" | cmp - "$bucket/$image_key"
    fi
    if [[ -s $scratch/article.json ]]; then
        get /api/editorial | jq -e --slurpfile expected "$scratch/article.json" '
            any(.items[]; .kind == "article" and ({slug, revision, body} == $expected[0]))' >/dev/null
    fi
}

start stable
smoke
stop_release
# Deliberately omit the web bundle, leaving the API healthy.
start candidate
if ((legacy)); then
    [[ $(status /) == 503 ]] || fail "Expected an unavailable legacy storefront"
else
    [[ $(status /live) == 503 ]] || fail "Expected nginx to detect a missing bundle"
    [[ $(status /) =~ ^[45] ]] || fail "Expected an unavailable storefront"
fi
stop_release
start stable
smoke
digest "$tempdb" | cmp - "$snapshot/tables.sha256"
echo "Rollback verified: /ready, storefront, catalog, S3 preview and database hashes"
