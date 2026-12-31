#!/bin/bash
# Runs inside the local control-plane VM. Only known operations are accepted.
set -euo pipefail
[[ -f /qa/auth && $(hostname) == piano-server && $KUBECONFIG == /etc/rancher/k3s/k3s.yaml ]]
cd /qa
export DEMO_AUTH
DEMO_AUTH=$(cat auth)

retry() {
    local limit=$((SECONDS + $1))
    shift
    until "$@"; do
        (( SECONDS < limit )) || return 1
        sleep 5
    done
}

ready() {
    kubectl get node piano-server piano-agent >/dev/null 2>&1 &&
        kubectl -n kube-system get deployment traefik >/dev/null 2>&1
}

deploy() {
    retry 180 ready
    kubectl wait --for=condition=Ready node/piano-server node/piano-agent --timeout=120s
    kubectl -n kube-system rollout status deployment/traefik --timeout=120s
    kubectl apply -k deploy/k8s/bootstrap
    bash deploy/k8s/secrets.sh
    python3 -u deploy/cluster.py install --host "$HOST" --release /payload/release.json \
        --seed /payload/seed.tar.gz --seed-sha256 "$(cat /payload/seed.sha256)"
    kubectl create namespace monitoring
    openssl rand -hex 32 | tr -d '\n' >/qa/grafana
    kubectl -n monitoring create secret generic piano-grafana \
        --from-literal=admin-user=admin --from-file=admin-password=/qa/grafana
    # In this air-gapped demo the webhook stays on the server VM.
    kubectl -n monitoring create secret generic piano-notifications --from-literal=url=http://10.77.0.10:8111
    bash deploy/monitoring/install.sh | grep -E '^Release |^NAME:|^STATUS:|^statefulset.apps'
}

metrics() {
    curl --max-time 8 -fsS 'http://127.0.0.1:19090/api/v1/query?query=up' |
        jq -Me '[.data.result[] | select(.value[1]=="1") | .metric] |
            ([.[] | select(.job=="node-exporter") | .node] | unique == ["piano-agent","piano-server"]) and
            ([.[] | select(.job=="api")] | length == 2) and
            any(.[]; .job=="kube-state-metrics")'
}

# Run the dashboard queries themselves. A panel must report a numeric value
# for each distinct VM. The two disk panels must include the root filesystem.
node_panel() {
    local id=$1 query
    query=$(jq -Mer --argjson id "$id" '.panels[] | select(.id==$id) | .targets[0].expr' deploy/monitoring/pianoforma.json)
    printf 'Grafana panel %s, PromQL %s\n' "$id" "$query"
    curl -fsSG --max-time 8 --data-urlencode "query=$query" http://127.0.0.1:19090/api/v1/query |
        jq -Mec --argjson id "$id" '[.data.result[] | select($id < 7 or .metric.mountpoint == "/") |
            {node: .metric.node, device: .metric.device, mount: .metric.mountpoint,
             timestamp: .value[0], value: (.value[1] | tonumber)}] |
            sort_by(.node) | select(map(.node)==["piano-agent","piano-server"]) |
            select(all(.[]; (.value | isfinite) and .value >= 0))'
}

smoke() {
    (cd deploy && python3 -c 'from smoke import verify; verify("https://piano.test", "duration")')
}

date -u
case $1 in
    install) deploy ;;
    down)
        kubectl wait --for=condition=Ready=Unknown node/piano-agent --timeout=110s
        kubectl get nodes
        exit 0 ;;
    check)
        kubectl wait --for=condition=Ready node/piano-agent --timeout=180s
        for service in db storage; do
            kubectl -n pianoforma rollout status "statefulset/$service" --timeout=180s
        done
        for service in api worker web; do
            kubectl -n pianoforma rollout status "deployment/$service" --timeout=180s
        done
        retry 120 smoke ;;
    *) exit 2 ;;
esac
kubectl get nodes -o wide -L pianoforma.io/role,pianoforma.io/storage
kubectl -n pianoforma get pods -o wide
kubectl -n pianoforma get pvc
helm -n monitoring ls
kubectl -n monitoring get pods
kubectl -n monitoring port-forward --address 127.0.0.1 svc/monitoring-prometheus 19090:9090 >/qa/prometheus.log 2>&1 &
forward=$!
trap 'kill "$forward" 2>/dev/null || true' EXIT
sleep 1
retry 150 metrics
retry 90 kubectl top nodes
echo 'Both node exporters, both API replicas and kube-state-metrics are UP'
for panel in 5 6 7 8; do retry 120 node_panel "$panel"; done
date -u
