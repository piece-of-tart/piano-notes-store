#!/usr/bin/env bash
# Each run owns a Compose project. Nothing from the development stack is reused.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
source deploy/test-nginx.sh

fail() { echo "$*" >&2; exit 1; }
case ${1:-} in
    integration|smoke|restore-check) [[ $# == 1 ]] || fail "Unexpected arguments for $1" ;;
    e2e) ;;
    *) echo "Usage: $0 integration | smoke | e2e [Playwright options] | restore-check" >&2; exit 2 ;;
esac
for cmd in docker curl python3 pdfinfo pdftoppm prlimit convert identify jq; do
    command -v "$cmd" >/dev/null || fail "Missing: $cmd"
done
if [[ $1 != integration ]]; then
    for program in api worker seed migrate admin; do
        [[ -x .local/bin/$program ]] || fail "Build $program first (make backend)"
    done
fi
if [[ $1 != integration && ! -s web/dist/index.html ]]; then
    fail "Build the web client first (make web)"
fi

# Override even exported developer settings. The same Compose project must be
# visible to rehearse.sh, which runs docker compose itself.
runid="qa$(python3 -c 'import secrets; print(f"{secrets.randbits(64):020d}")')"
export COMPOSE_PROJECT_NAME="pianoforma-$runid" COMPOSE_FILE="$PWD/compose.yaml"
export COMPOSE_DISABLE_ENV_FILE=1 COMPOSE_PATH_SEPARATOR=:
unset COMPOSE_ENV_FILES COMPOSE_PROFILES PIANO_LISTEN_FILE PIANO_TEST_URL TEST_DATABASE_URL GOCOVERDIR
export DB_PORT=0 STORAGE_PORT=0 API_PORT=0
DB_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
STORAGE_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
export DB_PASSWORD STORAGE_PASSWORD PGPASSWORD="$DB_PASSWORD"
export STORAGE_USER=piano STORAGE_TLS=false STORAGE_REGION=us-east-1
export APP_ENV=test SEED_ROOT="$PWD/seed" SIM_SECRET="simulator-$runid"

build=(--build)
remove_image=(--rmi local)
if [[ -n ${TEST_STORAGE_IMAGE:-} ]]; then
    # An explicitly selected local image belongs to the developer.
    COMPOSE_FILE+=":$PWD/deploy/test-image.yaml"
    build=(--no-build --pull never)
    remove_image=()
fi

mkdir -p .local
scratch=$(mktemp -d "$PWD/.local/test-stack.XXXXXXXX")
export PIANO_TEST_LOG="$scratch/api.log"
pids=()
stop_processes() {
    local pid rc=0
    for pid in "${pids[@]}"; do
        kill -TERM "$pid" 2>/dev/null || rc=1
        wait "$pid" || rc=1
    done
    pids=()
    return "$rc"
}
cleanup() {
    local status=$? log
    stop_nginx
    stop_processes || status=1
    if ((status != 0)); then
        for log in "$scratch"/*.log "$scratch"/nginx/*.log; do
            if [[ -f $log ]]; then cat "$log" >&2; fi
        done
    fi
    docker compose down --volumes "${remove_image[@]}" || status=1
    rm -rf -- "$scratch"
    exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Do not mix builds if another developer or suite rebuilds .local/bin.
mkdir "$scratch/bin"
if [[ $1 == integration ]]; then
    # Count the actual binaries separately from the tests that call them.
    mkdir "$scratch/counters"
    export GOCOVERDIR="$scratch/counters" GORACE="halt_on_error=1 atexit_sleep_ms=0"
    go build -mod=readonly -buildvcs=false -race -cover -covermode=atomic \
        -o "$scratch/bin/" ./cmd/{api,migrate,worker,seed,admin}
else
    cp .local/bin/{api,migrate,worker,seed,admin} "$scratch/bin/"
fi
export PIANO_ADMIN_BIN="$scratch/bin/admin"
if [[ $1 == e2e || $1 == smoke ]]; then
    cp -R web/dist "$scratch/dist"
fi
echo "Starting $COMPOSE_PROJECT_NAME ($1)"
docker compose up -d --wait "${build[@]}" db storage
db_addr=$(docker compose port db 5432)
STORAGE_ADDR=$(docker compose port storage 9000)
for addr in "$db_addr" "$STORAGE_ADDR"; do
    [[ $addr =~ ^127\.0\.0\.1:[1-9][0-9]*$ ]] || fail "Expected a private loopback port"
done
export STORAGE_ADDR
export DATABASE_URL="postgres://piano@$db_addr/piano?sslmode=disable"

if [[ $1 == restore-check ]]; then
    # pg_dump and the rehearsal use the public schema of this disposable DB.
    export STORAGE_BUCKET=scores
else
    # Keep the schema/bucket guard used by the tests that suspend all sales.
    export STORAGE_BUCKET="$runid"
    DATABASE_URL+="&search_path=$runid"
    docker compose exec -T db psql -X -U piano -d piano -v ON_ERROR_STOP=1 -c "CREATE SCHEMA $runid"
fi

# These commands must work independently of the object store. The second
# migration exercises the upgrade path on an already populated database.
STORAGE_ADDR=127.0.0.1:1 "$scratch/bin/migrate"
"$scratch/bin/seed" -init-storage
STORAGE_ADDR=127.0.0.1:1 "$scratch/bin/migrate" -strict
STORAGE_ADDR=127.0.0.1:1 "$PIANO_ADMIN_BIN" sales status | jq -e '.paused == false' >/dev/null

if [[ $1 == restore-check ]]; then
    STORAGE_SOURCE=compose ./deploy/rehearse.sh --temporary
    exit 0
fi

"$scratch/bin/worker" >"$scratch/worker.log" 2>&1 &
pids+=("$!")
LISTEN=127.0.0.1:0 PIANO_LISTEN_FILE="$scratch/listen" PENDING_ALERT_AFTER=1s \
    "$scratch/bin/api" >"$PIANO_TEST_LOG" 2>&1 &
pids+=("$!")

# Let the OS allocate the port atomically while the API holds the socket.
for _ in {1..100}; do
    for pid in "${pids[@]}"; do
        kill -0 "$pid" 2>/dev/null || fail "API or worker stopped unexpectedly"
    done
    if [[ -s $scratch/listen ]]; then
        addr=$(<"$scratch/listen")
        if [[ $addr =~ ^127\.0\.0\.1:[1-9][0-9]*$ ]] &&
            curl --noproxy '*' -fs --max-time 2 "http://$addr/ready" >/dev/null; then
            export PIANO_TEST_URL="http://$addr"
            break
        fi
    fi
    sleep 0.2
done
[[ -n ${PIANO_TEST_URL:-} ]] || fail "Timed out waiting for the API"

case $1 in
    integration)
        # Read-only audits depend on a freshly seeded catalog.
        npm --prefix web run test:integration
        TEST_DATABASE_URL="$DATABASE_URL" go test -buildvcs=false -mod=readonly -tags=integration \
            -race -count=1 -p=1 -parallel=1 -covermode=atomic -coverprofile="$scratch/packages.out" \
            ./cmd/... ./contracts/... ./internal/... ./tests/...
        stop_processes || fail "API or worker terminated abnormally"
        report=".local/coverage-integration/$runid"
        mkdir -p "$report"
        go tool covdata textfmt -i="$GOCOVERDIR" -o="$report/services.out"
        cp "$scratch/packages.out" "$report/packages.out"
        for profile in packages services; do
            go tool cover -html="$report/$profile.out" -o "$report/$profile.html"
            echo "Coverage $report/$profile.html"
            go tool cover -func="$report/$profile.out" | tail -1
        done ;;
    smoke|e2e)
        start_nginx "$addr" "$scratch/dist" "$PWD/deploy/nginx" "$scratch/nginx"
        export PIANO_TEST_URL="$web_url"
        check_web "$scratch/dist"
        curl --noproxy '*' -fsS --max-time 5 "$web_url/api/scores?limit=1" |
            jq -e '.total > 0 and (.items | length) == 1' >/dev/null
        image_id=$(curl --noproxy '*' -fsS --max-time 5 "$web_url/api/editorial" |
            jq -er '[.items[] | select(.kind=="article")][0].assetId | numbers')
        curl --noproxy '*' -fsS --max-time 5 "$web_url/media/images/$image_id/small" > "$scratch/cover.webp"
        [[ $(identify -format '%m' "$scratch/cover.webp") == WEBP ]] || fail "Expected a WebP image"
        echo "Smoke passed: nginx, SPA routes, catalog, article, image, internal paths"
        if [[ $1 == e2e ]]; then
            npm --prefix web run e2e -- "${@:2}" --workers=1 --output="test-results/$runid"
        fi ;;
esac
