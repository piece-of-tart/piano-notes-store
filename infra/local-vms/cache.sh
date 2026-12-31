#!/usr/bin/env bash
# Optional staging on a connected build machine. No VM or cloud resources here.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
base=$(cd "$here/../.." && pwd)/.local
state="$base/local-vms"
cache="$state/cache"
[[ ! -L $base && ! -L $state && ! -L $cache ]]
mkdir -p "$cache"
[[ -O $state && $(stat -c %a "$state") == 700 ]]
exec 9<"$state"
flock -n 9 || { echo 'Local VMs are busy.' >&2; exit 2; }
stage=$(mktemp -d "$cache/fetch.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT

# Keep the original index alongside the native config, manifest and layers.
while read -r name digest; do
    src="docker://${name%:*}@$digest"
    key=${digest#sha256:}
    skopeo inspect --raw "$src" >"$stage/$key"
    printf '%s  %s\n' "$key" "$stage/$key" | sha256sum --strict --quiet -c -
    skopeo --override-os linux --override-arch amd64 copy --preserve-digests "$src" "dir:$stage/$key.files"
    (
        cd "$stage/$key.files"
        file=$(sha256sum manifest.json | cut -d' ' -f1)
        mv -T manifest.json "$cache/$file"
        for layer in *; do
            if [[ $layer =~ ^[0-9a-f]{64}$ ]]; then
                printf '%s  %s\n' "$layer" "$layer" | sha256sum --strict --quiet -c -
                mv -T "$layer" "$cache/$layer"
            fi
        done
    )
    mv -T "$stage/$key" "$cache/$key"
done <"$here/images.lock"

# The K3s v1.35.5+k3s1 container has one layer. Store its uncompressed tar.
src=docker://docker.io/rancher/k3s@sha256:2074403abe1bded11ef3dde09d457e13be8e0b64c218b1c4f8269b4565cfbc65
skopeo --override-os linux --override-arch amd64 copy "$src" "dir:$stage/k3s"
cd "$stage/k3s"
layer=$(jq -er '.layers | select(length == 1) | .[0].digest | sub("^sha256:";"")' manifest.json)
gzip -dcf "$layer" >k3s.tar
layer_sha256=be5e04f4f5894e1d8e18110388c3b2f94e0f937d916dc5a06db4d9d06a98f3a6
printf '%s  k3s.tar\n' "$layer_sha256" | sha256sum --strict --quiet -c -
mv k3s.tar "$cache/$layer_sha256"
