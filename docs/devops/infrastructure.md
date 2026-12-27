# Стенд Pianoforma на OpenStack

[Terraform](../../infra/terraform/cloud/) описывает виртуальные машины, сеть и диски, [Ansible](../../infra/ansible/site.yml) настраивает узлы. OpenStack выбран как шаблон для совместимого облака. Фактический провайдер и стоимость не согласованы. Команды установки ниже предназначены для согласованного проекта. Проверить конфигурацию локально можно без облачного аккаунта.

## Проверки без виртуальных машин

Нужны Terraform 1.12.2, Python 3.12 и чистое виртуальное окружение. Провайдеры закреплены в `.terraform.lock.hcl`. При первой инициализации Terraform загружает плагины. Тесты с [mock_provider](https://developer.hashicorp.com/terraform/language/tests/mocking) проверяют состав узлов, сетевые ограничения, адреса и ограничения кворума. Пример nginx использует [самостоятельное состояние](../../labs/terraform-nginx/).

```bash
terraform fmt -check -recursive infra/terraform
terraform -chdir=infra/terraform/cloud init -backend=false -lockfile=readonly
terraform -chdir=infra/terraform/cloud validate
terraform -chdir=infra/terraform/cloud test
python3 -m venv .local/ansible
. .local/ansible/bin/activate
pip install -r infra/ansible/requirements.txt
cd infra/ansible
ansible-inventory -i examples/cluster.yml --graph
ansible-playbook -i examples/cluster.yml site.yml --syntax-check
ansible-playbook -i examples/cluster.yml -i examples/runner.yml runner.yml --syntax-check
ansible-playbook -i examples/cluster.yml verify-pull.yml --syntax-check
ansible-playbook -i examples/cluster.yml check-templates.yml
ansible-playbook -i examples/cluster.yml -i examples/ha.yml check-templates.yml
```

Последние два прогона работают локально и проверяют отрисовку параметров для двух и пяти машин. Работа дисков, TLS, сети и реального переключения узлов проверяется отдельно на стенде.

## Параметры, которые выбирает оператор

Согласуйте облако, проект, зоны доступности, образы, тарифы, лимиты CPU и RAM, объём каждого диска, стоимость внешних IPv4, маршрутизатора, балансировщика, трафика и хранения архивов. Подтвердите срок жизни окружения. Шаблон требует Nova, Neutron и Cinder, поддержку загрузки с тома и согласованные зоны compute и volume. Для образа Ubuntu 24.04 amd64 необходимы cloud-init и пользователь ubuntu с sudo.

Текущие StatefulSet запрашивают 10 GiB для PostgreSQL и 30 GiB для S3. Дополнительно посчитайте тома мониторинга и запас на рост, файловую систему и временную копию при [репетиции восстановления](k8s-recovery.md). На диске Registry нужно место под все версии образов, которые ещё могут потребоваться для отката или восстановления. Значения из mock-тестов не предназначены для расчёта мощности стенда.

| Вариант | Как устроен | Границы доступности |
|---|---|---|
| 1 server и 1 agent | K3s с SQLite, Registry на server01, локальные данные на agent01 | Потеря server останавливает управление. Потеря agent блокирует локальные данные |
| 3 или 5 server и от 1 agent | Встроенный etcd, отдельные зоны, внешний TCP-балансировщик на 6443 с проверкой готовности серверов | [Кворум](https://docs.k3s.io/datastore/ha-embedded) сохраняется при потере одного из трёх или двух из пяти серверов. Резервирование Registry, входа, PostgreSQL и S3 требует собственных решений |

Задайте `api_balancer.host` и `api_balancer.cidr` для многосерверной схемы. Этот адрес и DNS должны быть готовы до Ansible. Балансировщик, маршрут из сети CI и VPN предоставляет окружение. Серверы имеют статические адреса .10-.14, агенты начинаются с .30. Для смены числа управляющих узлов действующего кластера нужен отдельный план перехода и копия данных. Перед удалением узла выполните drain, проверьте перенос томов и корректно удалите его из состава кластера.

### Сеть

Укажите SSH-ключ и IPv4 CIDR операторов, проверяющих и runner в [примере параметров](../../infra/terraform/cloud/cluster.tfvars.example). Допустимы сети от /24 до /32, предпочтительно /32. Для runner требуется частный адрес. Используйте адрес источника после преобразования NAT. По умолчанию внешние IP не выделяются, оператору нужен маршрут до подсети машин. При необходимости отдельно согласуйте `floating_ip_pool` в той же внешней сети. CIDR узлов должен отличаться от сетей VPN, runner, подов 10.42.0.0/16 и сервисов 10.43.0.0/16. Нужен исходящий доступ к пакетам Ubuntu, Git, GitHub Releases и реестрам образов.

| Откуда | Куда | Разрешено |
|---|---|---|
| SSH CIDR | все машины | TCP 22 |
| Demo CIDR и runner | Traefik | TCP 443 |
| Частная сеть runner | server, Registry | TCP 6443 и 5000 |
| Узлы | server, Registry | TCP 6443 и 5000 |
| Между узлами | Flannel и kubelet | UDP 8472 и TCP 10250 |
| Между server при HA | etcd | TCP 2379-2380 |

См. [требования K3s](https://docs.k3s.io/installation/requirements). Используйте отдельные группы доступа для других систем. PostgreSQL, S3, метрики, Grafana и NodePort извне закрыты. Для HTTPS домена требуется сертификат Ingress. Для демо с известными паролями используйте изолированный вход, ограничьте пользователей и не добавляйте реальные платежи.

## Создание после согласования

Аутентификация облака берётся из настроек OpenStack CLI, например `OS_CLOUD`. Состояние храните вне кластера в защищённом backend с блокировкой. Для [HTTP backend](https://developer.hashicorp.com/terraform/language/backend/http) настройте `TF_HTTP_ADDRESS`, адреса и методы блокировки и разблокировки, аутентификацию и доверенный CA средствами окружения. Секреты, планы и inventory храните вне Git с режимом доступа 0600. Ниже все пути отсчитываются от корня репозитория.

```bash
umask 077
cd infra/terraform/cloud
cp backend.tf.example backend.tf
cp cluster.tfvars.example terraform.tfvars
# Заполните значения после проверки сети и стоимости.
terraform init -reconfigure -lockfile=readonly
terraform validate
terraform plan -out=reviewed.tfplan
terraform show reviewed.tfplan
# Применяйте только проверенный план.
terraform apply reviewed.tfplan
terraform plan -detailed-exitcode
terraform output api_targets
terraform output runner_endpoints
terraform output -json ansible_inventory > ../../ansible/inventory.generated.yml
```

Сопоставьте идентификаторы ВМ, зон, адресов и дисков с консолью облака. Ожидается код 0 повторного плана. Сверьте ключи SSH-хостов по доверенному каналу, внесите их в known_hosts. Для доступа к закрытому Git выдайте пользователю ubuntu ключ только для чтения и проверьте отпечаток Git-хоста. Репозиторию нужен полный SHA коммита, доступный по ветке или тегу.

### Первое включение

На каждой машине отдельный загрузочный том. Дополнительные диски Registry и данных сохраняются при замене ВМ. Сверьте `volume_id` с `/dev/disk/by-id/virtio-<первые 20 знаков UUID>`. Для другого драйвера укажите `volume_device` в приватном inventory через стабильное имя в `/dev/disk/by-id/`. При подключении существующего диска проверьте UUID и резервную копию. Playbook создаёт ext4 только по явному флагу, если не обнаружено сигнатур. Каталоги монтирования должны быть пустыми или содержать уже подключённый ожидаемый том.

Задайте переменные контроллера через Ansible Vault или окружение защищённого процесса. Нужны `PIANO_REPO` без встроенных паролей, `PIANO_COMMIT` из 40 символов, `PIANO_REGISTRY_READER_PASSWORD` и `PIANO_REGISTRY_WRITER_PASSWORD` по 24-72 ASCII-символа, отдельный случайный `PIANO_K3S_AGENT_SECRET` от 32 символов из букв, цифр, дефиса и подчёркивания. Храните эти значения между прогонами. Для Registry необходим абсолютный путь `PIANO_TLS_DIR` с `ca.crt`, `registry.crt` с IP SAN и `registry.key`. На учебном стенде допустим выделенный локальный CA. Его закрытый ключ хранится только на машине выпуска сертификатов. Запланируйте перевыпуск до истечения 90 дней.

```bash
cd infra/ansible
# Для локального CA подставьте реальный частный IP из runner_endpoints.
./make-registry-cert.sh 10.71.0.10 "$PIANO_TLS_DIR"
ansible-inventory -i inventory.generated.yml --graph
ansible -i inventory.generated.yml all -m ping
# Только на новом стенде после сверки дисков.
ansible-playbook -i inventory.generated.yml site.yml -e '{"initialize_new_disks":true,"initialize_cluster":true}'
# Обычный повторный прогон без флагов инициализации.
ansible-playbook -i inventory.generated.yml site.yml
ansible -i inventory.generated.yml registry -b -m command -a 'k3s kubectl get nodes -o wide'
ansible -i inventory.generated.yml registry -b -m command -a 'k3s kubectl get pods -A'
```

K3s v1.35.5+k3s1 использует Traefik и containerd. Серверы обновляются по одному. В конфигурации есть метки `pianoforma.io/role=agent|server` и `pianoforma.io/storage=true` на первом агенте. Монтирование `/var/lib/rancher/k3s/storage` сохраняет данные [local-path](https://docs.k3s.io/add-ons/storage) на отдельном диске. При восстановлении потребуются также объекты PV/PVC и исходная привязка узла. Сохраните [базу K3s и server token](https://docs.k3s.io/datastore/backup-restore) независимо от согласованной копии PostgreSQL и S3.

### Registry и доступ CI

Registry работает в Docker вне K3s с диском `/srv/piano-registry`. Nginx принимает TLS на частном адресе первой ВМ, backend слушает только 127.0.0.1. Для [Basic Auth](https://nginx.org/en/docs/http/ngx_http_auth_basic_module.html) чтение разрешено логинам reader и writer. Запись разрешена writer. [K3s](https://docs.k3s.io/installation/private-registry) получает конфигурацию containerd для чтения. Ключи и пароли не включаются в Terraform state.

Используйте доверенный runner, изолированный от PR, с маршрутом до обеих ВМ. Подготовьте его реальный inventory на основе `examples/runner.yml`, задайте только путь к публичному CA и установите доверие Docker. Доступ к публикации выдавайте только на время защищённой job. Для CD используйте отдельное удостоверение и RoleBinding пространства pianoforma. Административный kubeconfig остаётся на узле.

```bash
cd infra/ansible
ansible-playbook -i inventory.generated.yml -i inventory.runner.yml runner.yml
# После публикации экспортируйте полный digest migrate из release.json.
ansible-playbook -i inventory.generated.yml verify-pull.yml
```

Для `verify-pull.yml` задайте `PIANO_MIGRATE_IMAGE` вида `10.71.0.10:5000/pianoforma/migrate@sha256:...` и пароль reader. Playbook проверяет Docker и containerd на агентах, вызывает `migrate -help` в контейнере без сети. Сверьте digest образа с манифестом выпуска и проверьте код выхода команды. Отдельно проверьте обновление, перезапуск подов и [восстановление в изолированном namespace](k8s-recovery.md). Полный отказ ВМ проверяйте только на разрешённом стенде. Локальные проверки шаблонов не демонстрируют отказоустойчивость.

Перед выключением стенда проверьте внешние копии и сохраните результаты проверки. Для дисков данных и Registry задан `prevent_destroy`. Перед согласованным удалением или передачей дисков отдельно зафиксируйте их дальнейшую судьбу, затем пересмотрите защиту и проверьте план уничтожения для этого состояния.
