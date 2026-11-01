#!/usr/bin/env bash
# Run once in a new, disposable chat namespace before the first deployment.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
kubectl apply -f namespace.yaml
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
openssl rand -base64 512 > "$tmp/keyfile"
openssl rand -hex 32 | tr -d '\n' > "$tmp/root"
openssl rand -hex 32 | tr -d '\n' > "$tmp/app"
kubectl -n chat create secret generic chat-mongo --from-file="$tmp"
