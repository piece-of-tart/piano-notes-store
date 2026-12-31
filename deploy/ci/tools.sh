#!/usr/bin/env bash
# The CI runners and development profile target Linux/amd64.
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ $(uname -sm) == 'Linux x86_64' ]] || { echo "Install tools individually on other platforms" >&2; exit 1; }
export GOBIN="$PWD/.local/tools"
mkdir -p "$GOBIN"
cache=$(mktemp -d)
trap 'rm -rf -- "$cache"' EXIT
fetch() {
    curl -fsSL --retry 3 "$1" -o "$cache/$2"
    echo "$3  $cache/$2" | sha256sum --check
}
case ${1:-all} in
    security|all)
        go install golang.org/x/vuln/cmd/govulncheck@v1.11.0
        fetch https://github.com/gitleaks/gitleaks/releases/download/v8.28.0/gitleaks_8.28.0_linux_x64.tar.gz gitleaks.tar.gz a65b5253807a68ac0cafa4414031fd740aeb55f54fb7e55f386acb52e6a840eb
        tar xzf "$cache/gitleaks.tar.gz" -C "$GOBIN" gitleaks
        ;;
esac
case ${1:-all} in
    infra|all)
        go install github.com/yannh/kubeconform/cmd/kubeconform@v0.7.0
        go install github.com/rhysd/actionlint/cmd/actionlint@v1.7.9
        fetch https://github.com/koalaman/shellcheck/releases/download/v0.11.0/shellcheck-v0.11.0.linux.x86_64.tar.xz shellcheck.tar.xz 8c3be12b05d5c177a04c29e3c78ce89ac86f1595681cab149b65b97c4e227198
        tar xJf "$cache/shellcheck.tar.xz" -C "$GOBIN" --strip-components=1 shellcheck-v0.11.0/shellcheck
        fetch https://dl.k8s.io/release/v1.35.5/bin/linux/amd64/kubectl kubectl 90f75ea6ecc9ea5633262e1c0b83a40560003b30fc94a04cb099404fcef0c224
        install -m755 "$cache/kubectl" "$GOBIN/kubectl"
        fetch https://get.helm.sh/helm-v3.19.2-linux-amd64.tar.gz helm.tar.gz 2114c9dea2844dce6d0ee2d792a9aae846be8cf53d5b19dc2988b5a0e8fec26e
        tar xzf "$cache/helm.tar.gz" -C "$GOBIN" --strip-components=1 linux-amd64/helm
        fetch https://releases.hashicorp.com/terraform/1.12.2/terraform_1.12.2_linux_amd64.zip terraform.zip 1eaed12ca41fcfe094da3d76a7e9aa0639ad3409c43be0103ee9f5a1ff4b7437
        unzip -oq "$cache/terraform.zip" terraform -d "$GOBIN"
        python3 -m venv .local/ansible
        .local/ansible/bin/python -m pip install -r infra/ansible/requirements.txt PyYAML==6.0.3 ruff==0.14.13
        ;;
    security) ;;
    *) echo "Use security, infra or all" >&2; exit 2 ;;
esac
