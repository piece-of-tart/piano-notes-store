#!/usr/bin/env bash
# Administrative bootstrap. Never run from a PR or application CD job.
set -euo pipefail
: "${KUBECONFIG:?Supply a trusted kubeconfig}"
: "${KUBE_CONTEXT:?Choose the intended cluster explicitly}"
source "$(dirname "$0")/charts.sh"

cluster() { kubectl --context "$KUBE_CONTEXT" "$@"; }
install_chart() {
    local release=$1
    helm upgrade --install "$release" "${charts[$release]}" \
        --kube-context "$KUBE_CONTEXT" --namespace monitoring -f "$release.yaml" \
        --atomic --wait --timeout 10m --history-max 5
}
cluster get namespace pianoforma monitoring
cluster get storageclass local-path
cluster -n monitoring get secret piano-grafana piano-notifications -o name

# Secure internal HTTP endpoints before any pods start. The initial Helm
# install registers the CRDs used by the ServiceMonitor and PrometheusRule.
cluster apply -f access.yaml
install_chart stack
cluster apply -k .
install_chart loki
install_chart alloy

for name in prometheus-monitoring-prometheus alertmanager-monitoring-alertmanager; do
    cluster -n monitoring wait --for=create "statefulset/$name" --timeout=120s
    cluster -n monitoring rollout status "statefulset/$name" --timeout=300s
done
cluster -n monitoring get pods,pvc
