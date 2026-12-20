#!/usr/bin/env bash
# Classroom CA for an isolated Registry. Never overwrite an existing issuer.
set -euo pipefail
umask 077
if [[ $# != 2 ]]; then
    echo "Usage: $0 PRIVATE_REGISTRY_IP NEW_DIRECTORY" >&2
    exit 2
fi
ip=$(python3 -c 'import ipaddress,sys; a=ipaddress.IPv4Address(sys.argv[1]); sys.exit("expected a private IPv4 address") if not a.is_private else print(a)' "$1")
mkdir -- "$2"
cd -- "$2"
openssl req -x509 -newkey rsa:3072 -nodes -days 365 -sha256 -subj '/CN=Pianoforma Registry Lab CA' \
    -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -keyout ca.key -out ca.crt
openssl req -new -newkey rsa:3072 -nodes -sha256 -subj "/CN=$ip" -keyout registry.key -out registry.csr
printf '%s\n' "subjectAltName=IP:$ip" 'basicConstraints=critical,CA:FALSE' 'extendedKeyUsage=serverAuth' > server.ext
openssl x509 -req -in registry.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 90 -sha256 \
    -extfile server.ext -out registry.crt
openssl verify -verify_ip "$ip" -CAfile ca.crt registry.crt
