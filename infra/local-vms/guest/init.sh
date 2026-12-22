#!/bin/bash
# This file is PID 1 on a disposable disk. Never run on the workstation.
[[ $$ == 1 && -f /qa/verify.sh && -f /token ]] || exit 2
set -eu
export PATH=/usr/bin:/bin:/sbin:/bin/aux
export HOME=/root
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t tmpfs -o mode=755 tmpfs /run
mount -t tmpfs -o mode=1777 tmpfs /tmp
mkdir -p /dev/{pts,shm} /sys/fs/cgroup /var/lib/rancher/k3s/agent/images /etc/rancher/k3s
mount -t devpts devpts /dev/pts
mount -t tmpfs tmpfs /dev/shm
mount -t cgroup2 cgroup2 /sys/fs/cgroup
ln -sf /proc/self/fd /dev/fd
ln -sf /proc/self/fd/0 /dev/stdin
ln -sf /proc/self/fd/1 /dev/stdout
ln -sf /proc/self/fd/2 /dev/stderr
mount --make-rshared /
mount -t ext4 -o ro,noload /dev/vdb /payload || exit 1
cp /payload/images/*.tar /var/lib/rancher/k3s/agent/images/
for m in br_netfilter overlay vxlan veth ip_tables iptable_nat xt_conntrack nf_tables; do modprobe "$m"; done
sysctl -qw net.ipv4.ip_forward=1 net.bridge.bridge-nf-call-iptables=1 net.bridge.bridge-nf-call-ip6tables=1
if grep -qw qa-server /proc/cmdline; then
  role=server; address=10.77.0.10; opts=(--write-kubeconfig-mode=600)
else
  role=agent; address=10.77.0.11; opts=(--server https://10.77.0.10:6443 --node-label=pianoforma.io/storage=true)
fi
hostname "piano-$role"
ip link set lo up
ip link set eth0 up
ip addr add "$address/24" dev eth0
# K3s expects a default interface. No gateway exists on the two-node wire.
ip route add default via 10.77.0.254
[[ -s /etc/machine-id ]] || tr -d - </proc/sys/kernel/random/uuid >/etc/machine-id
echo "QA host $(hostname) $(uname -r) $(cat /etc/machine-id) boot $(cat /proc/sys/kernel/random/boot_id)"
ip -br addr
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml KUBE_CONTEXT=default
export REGISTRY=airgap.test:5000/pianoforma HOST=piano.test
export TLS_CERT=/qa/tls TLS_KEY=/qa/key DEMO_USERS=/qa/users DEMO_CA=/qa/tls
if [[ $role == server ]]; then
    python3 -c '
from http.server import BaseHTTPRequestHandler, HTTPServer
class Receiver(BaseHTTPRequestHandler):
    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(204)
        self.end_headers()
HTTPServer(("10.77.0.10",8111), Receiver).serve_forever()
' >/qa/webhook.log 2>&1 &
    stty -F /dev/ttyS1 raw -echo
    (
        while IFS= read -r task; do
            result=0
            bash /qa/verify.sh "$task" </dev/null || result=$?
            echo "FINISHED $result"
        done
    ) </dev/ttyS1 >/dev/ttyS1 2>&1 &
fi
k3s "$role" --node-ip "$address" --node-name "piano-$role" --node-label="pianoforma.io/role=$role" --token-file /token --flannel-iface=eth0 "${opts[@]}" > /k3s.log 2>&1 &
kpid=$!
echo "k3s-$role pid $kpid"
if ! wait "$kpid"; then
    echo "k3s-$role exited"
    tail -n 8 /k3s.log
fi
poweroff -f
