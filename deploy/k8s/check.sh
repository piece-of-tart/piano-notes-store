#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
cache=${KUBECONFORM_CACHE:-.local/kubeconform}
mkdir -p "$cache"
for dir in bootstrap data jobs app; do
    kubectl kustomize "deploy/k8s/$dir" |
        kubeconform -strict -summary -kubernetes-version 1.35.0 -cache "$cache" \
          -schema-location default \
          -schema-location 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json'
done
python3 -m unittest discover -s tests/deploy
