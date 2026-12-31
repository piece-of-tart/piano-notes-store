#!/usr/bin/env bash
# Build the two immutable base disks without root, loop mounts or any network.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
state="$repo/.local/local-vms"
release=$(realpath "${1:?Supply a checked release directory and a full Git SHA}")
revision=${2:?Supply the full Git SHA}
kernel=${KERNEL_IMAGE:-/boot/vmlinuz-$(uname -r)}
modules=${kernel##*/vmlinuz-}
[[ $modules =~ ^[0-9.-]+-generic$ && -r $kernel && -d /lib/modules/$modules ]] || {
    echo 'Supply KERNEL_IMAGE=/path/to/vmlinuz-<version>-generic matching /lib/modules.' >&2
    exit 2
}
[[ ! -L $repo/.local && ! -L $state/cache ]]
mkdir -p "$state"
[[ ! -L $state && $(stat -c %a "$state") == 700 && -O $state ]]
exec 9<"$state"
flock -n 9 || { echo 'Local VMs are busy.' >&2; exit 2; }
for file in build.id root.raw payload.raw kernel server.qmp agent.qmp; do
    if [[ -e "$state/$file" || -L "$state/$file" ]]; then
        echo 'Destroy the previous pair and clean up its disks first.' >&2
        exit 2
    fi
done
stage=$(mktemp -d "$state/stage.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
cd "$stage"
python3 "$here/images.py" "$release" "$revision"
mkdir -p root/{sbin,usr/{bin,sbin,lib},etc/ssl,run,tmp,root,var/{log,lib},lib/modules,dev,sys,proc,payload}
cp -a "/lib/modules/$modules" root/lib/modules/
cp /usr/bin/bash root/bin/bash
cp "$(command -v helm)" root/bin/
cp "$(command -v kubectl)" root/usr/bin/
cp -a /usr/lib/python3.12 root/usr/lib/
mkdir -p root/usr/lib/python3/dist-packages
cp -a /usr/lib/python3/dist-packages/yaml root/usr/lib/python3/dist-packages/
tools=(/usr/bin/{python3.12,openssl,jq,curl,mount,umount,kmod,nsenter,findmnt,setsid})
cp -L "${tools[@]}" root/usr/bin/
ln -s python3.12 root/usr/bin/python3
ln -s /usr/bin/kmod root/sbin/modprobe
ldd /usr/bin/bash "${tools[@]}" /usr/lib/python3.12/lib-dynload/*.so |
    awk '$1 ~ /^\// && $1 !~ /:$/ {print $1} $3 ~ /^\// {print $3}' | sort -u >libs
while read -r lib; do cp -L --parents "$lib" root; done <libs
cp /etc/{protocols,services} root/etc
cp /etc/ssl/openssl.cnf root/etc/ssl
echo 'root:x:0:0:root:/root:/bin/bash' >root/etc/passwd
echo 'root:x:0:' >root/etc/group
echo 'hosts: files dns' >root/etc/nsswitch.conf
echo 'nameserver 10.77.0.254' >root/etc/resolv.conf
echo '127.0.0.1 localhost
10.77.0.10 piano-server
10.77.0.11 piano-agent piano.test' >root/etc/hosts
ln -s /proc/self/mounts root/etc/mtab
ln -s /run root/var/run
chmod 1777 root/tmp
mkdir -p root/qa/{deploy,.local/monitoring/charts}
# Only project inputs. Never send local kubeconfigs, secret manifests or extra values.
(
    cd "$repo/deploy"
    cp --parents cluster.py smoke.py k8s/secrets.sh \
        k8s/{app,bootstrap,data,jobs,wait-db}/kustomization.yaml \
        k8s/app/{api,ingress,web,worker}.yaml k8s/data/{db,storage}.yaml \
        k8s/bootstrap/{access,config,namespace,network}.yaml k8s/bootstrap/role.sql \
        k8s/jobs/{admin,migrate,seed}.yaml \
        monitoring/{charts.sh,charts.lock,install.sh,pianoforma.json,config.alloy} \
        monitoring/{access,alloy,api,kustomization,loki,rules,stack}.yaml "$stage/root/qa/deploy"
)
while read -r digest url; do
    chart="$repo/.local/monitoring/charts/${url##*/}"
    printf '%s  %s\n' "$digest" "$chart" | sha256sum --strict --quiet -c -
    cp "$chart" root/qa/.local/monitoring/charts/
done <"$here/../../deploy/monitoring/charts.lock"
awk '$2=="seed.tar.gz" {print $1}' "$release/SHA256SUMS" >payload/seed.sha256
install -m 755 "$here/guest/init.sh" root/init
cp "$here/guest/verify.sh" root/qa/
openssl rand -hex 32 >root/token
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=piano.test' \
    -addext 'subjectAltName=DNS:piano.test' -keyout root/qa/key -out root/qa/tls 2>/dev/null
python3 - <<'PY'
from pathlib import Path
import bcrypt, secrets
pw = secrets.token_hex(18)
Path("root/qa/users").write_bytes(b"qa:" + bcrypt.hashpw(pw.encode(), bcrypt.gensalt()) + b"\n")
Path("root/qa/auth").write_text("qa:" + pw)
PY
truncate -s 32G root.raw
truncate -s 3G payload.raw
mkfs.ext4 -q -F -E root_owner=0:0 -m 0 -d root root.raw
mkfs.ext4 -q -F -m 0 -d payload payload.raw
cp "$kernel" kernel
mv root.raw payload.raw kernel "$state/"
openssl rand -hex 16 >"$state/build.id"
