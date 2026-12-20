#!/usr/bin/env bash
# First installation only. Refuse to rotate a live password implicitly.
set -euo pipefail
: "${KUBECONFIG:?Set the kubeconfig of the isolated demo cluster}"
: "${KUBE_CONTEXT:?Choose a Kubernetes context}"
: "${TLS_CERT:?PEM certificate chain for the demo host}"
: "${TLS_KEY:?Private key for the demo host}"
: "${DEMO_USERS:?Path to a bcrypt htpasswd file}"
umask 077
files=$(mktemp -d)
trap 'rm -rf -- "$files"' EXIT
k=(kubectl --context "$KUBE_CONTEXT" --namespace pianoforma)
for name in owner runtime bucket signing demo-auth web-tls; do
    exists=$("${k[@]}" get secret "$name" --ignore-not-found -o name)
    [[ -z $exists ]] || { echo "Already initialized: $name" >&2; exit 1; }
done
grep -Eq '^[^:]+:\$2[aby]\$' "$DEMO_USERS" || { echo "Expected bcrypt htpasswd" >&2; exit 1; }
for mapping in owner:PGPASSWORD runtime:PGPASSWORD bucket:STORAGE_PASSWORD signing:SIM_SECRET; do
    name=${mapping%:*}
    key=${mapping#*:}
    openssl rand -hex 32 | tr -d '\n' >"$files/$name"
    "${k[@]}" create secret generic "$name" --from-file="$key=$files/$name"
done
"${k[@]}" create secret generic demo-auth --from-file="users=$DEMO_USERS"
"${k[@]}" create secret tls web-tls --cert="$TLS_CERT" --key="$TLS_KEY"
