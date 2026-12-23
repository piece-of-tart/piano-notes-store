#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
# actionlint also checks embedded Bash, but only when ShellCheck is installed.
shellcheck --version
actionlint
shellcheck -x -P SCRIPTDIR -S warning deploy/*.sh deploy/ci/*.sh deploy/k8s/*.sh \
    deploy/monitoring/{check,install}.sh infra/ansible/*.sh infra/local-vms/*.sh infra/local-vms/guest/*.sh
python_paths=(deploy infra/local-vms tests/deploy tests/ops tests/release)
ruff check "${python_paths[@]}"
ruff format --check "${python_paths[@]}"
terraform -chdir=infra/local-vms fmt -check -recursive
terraform -chdir=infra/local-vms validate
for dir in infra/terraform/cloud labs/terraform-nginx; do
    terraform -chdir="$dir" fmt -check -recursive
    terraform -chdir="$dir" init -backend=false -input=false -lockfile=readonly
    terraform -chdir="$dir" validate
    terraform -chdir="$dir" test
done
(
    cd infra/ansible
    ansible-playbook -i examples/cluster.yml site.yml --syntax-check
    ansible-playbook -i examples/cluster.yml -i examples/runner.yml runner.yml --syntax-check
    ansible-playbook -i examples/cluster.yml verify-pull.yml --syntax-check
    ansible-playbook -i examples/cluster.yml check-templates.yml
    ansible-playbook -i examples/cluster.yml -i examples/ha.yml check-templates.yml
)
bash deploy/k8s/check.sh
bash deploy/monitoring/check.sh
python3 -m unittest discover -s tests/release
python3 -m unittest discover -s tests/ops
