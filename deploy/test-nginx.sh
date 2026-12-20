#!/usr/bin/env bash
# Sourced by the browser and recovery runners. Use the actual release server
# block, including its proxy headers, upload limits, caching and SPA routes.
nginx_pid=

free_addr() {
    python3 -c 'import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1",0))
    print("127.0.0.1:%s"%sock.getsockname()[1])'
}

start_nginx() {
    local backend=$1 bundle=$2 config=$3 run=$4 addr
    [[ $backend =~ ^127\.0\.0\.1:[1-9][0-9]*$ ]] || fail "Expected an isolated API"
    command -v "${NGINX:-nginx}" >/dev/null || fail "Install nginx or set NGINX to its executable"
    mkdir -p "$run"
    ln -s "$bundle" "$run/web"
    if [[ -f $config/mime.types ]]; then
        cp "$config/mime.types" "$run/mime.types"
    else
        cp "${NGINX_MIME_TYPES:-/etc/nginx/mime.types}" "$run/mime.types"
    fi
    addr=$(free_addr)
    # Fail closed if the release no longer has the expected bindings.
    python3 - "$config/nginx.conf" "$addr" "$backend" > "$run/server.conf" <<'PY'
from pathlib import Path
import sys
source, addr, backend = sys.argv[1:]
config = Path(source).read_text()
for old, new in (("listen 8080;", f"listen {addr};"),
                 ("root /usr/share/nginx/html;", "root web;"),
                 ("http://api:8080", f"http://{backend}")):
    if old not in config:
        raise SystemExit(f"Cannot bind the release nginx configuration: missing {old}")
    config = config.replace(old, new)
print(config)
PY
    cat > "$run/nginx.conf" <<'NGINX'
daemon off;
worker_processes 1;
pid nginx.pid;
error_log stderr warn;
events { worker_connections 512; }
http {
    include mime.types;
    default_type application/octet-stream;
    access_log off;
    client_body_temp_path body;
    proxy_temp_path proxy;
    fastcgi_temp_path fastcgi;
    uwsgi_temp_path uwsgi;
    scgi_temp_path scgi;
    include server.conf;
}
NGINX
    # nginx reserves NGINX for inherited listener descriptors on binary upgrade.
    env -u NGINX "${NGINX:-nginx}" -p "$run/" -e stderr -c "$run/nginx.conf" > "$run/server.log" 2>&1 &
    nginx_pid=$!
    web_url="http://$addr"
    # The deliberately broken release in rehearse.sh must still proxy the API.
    for _ in {1..100}; do
        kill -0 "$nginx_pid" 2>/dev/null || break
        if curl --noproxy '*' -fs --max-time 2 "$web_url/api/sales-status" >/dev/null; then
            return
        fi
        sleep 0.1
    done
    cat "$run/server.log" >&2
    fail "Could not start the isolated nginx"
}

stop_nginx() {
    if [[ -n $nginx_pid ]]; then
        kill -TERM "$nginx_pid" 2>/dev/null || true
        wait "$nginx_pid" 2>/dev/null || true
        nginx_pid=
    fi
}

check_web() {
    local bundle=$1 path code
    for path in / /admin /journal/chopin; do
        curl --noproxy '*' -fsS --max-time 5 "$web_url$path" | cmp - "$bundle/index.html"
    done
    curl --noproxy '*' -fsS --max-time 5 "$web_url/live" >/dev/null
    for path in /ready /metrics /assets/missing.js; do
        code=$(curl --noproxy '*' -sS --max-time 5 -o /dev/null -w '%{http_code}' "$web_url$path")
        [[ $code == 404 || $code == 403 ]] || fail "Unexpected status $code on $path"
    done
}
