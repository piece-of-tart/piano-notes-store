#!/usr/bin/env bash
# No kubeconfig or running cluster needed.
set -euo pipefail
[[ $# == 0 || ( $# == 1 && $1 == --full ) ]] || { echo "Usage: $0 [--full]" >&2; exit 2; }
source "$(dirname "$0")/charts.sh"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

for release in stack loki alloy; do
    options=(--namespace monitoring --kube-version 1.35.5 -f "$release.yaml")
    helm lint --strict "${charts[$release]}" "${options[@]}"
    helm template "$release" "${charts[$release]}" "${options[@]}" > "$tmp/$release.yaml"
done
kubectl kustomize . > "$tmp/extra.yaml"
helm show crds "${charts[stack]}" > "$tmp/crds.yaml"
python3 validate.py "$tmp"
mkdir -p "$cache/schemas"
kubeconform -strict -summary -kubernetes-version 1.35.0 -cache "$cache/schemas" \
    -schema-location "$tmp/{{.ResourceKind}}-{{.ResourceAPIVersion}}.json" \
    -schema-location default "$tmp"/{stack,loki,alloy,extra}.yaml

if [[ ${1:-} == --full ]]; then
    promtool check rules "$tmp/rules.yaml" "$tmp/panels.yaml"
    cp alerts.test.yaml "$tmp/"
    promtool test rules "$tmp/alerts.test.yaml"
    amtool check-config "$tmp/alertmanager.yaml"
    loki -config.file="$tmp/loki-config.yaml" -verify-config=true
    alloy validate "$tmp/config.alloy"
fi
