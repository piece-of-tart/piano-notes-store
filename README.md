# Pianoforma

Каталог нот для фортепиано.

## Витрина

Команда `docker compose up -d --build` собирает два образа. Откройте http://127.0.0.1:18080/ или задайте другой `WEB_PORT`. Браузер запрашивает `/api/editions` на том же хосте. В сети Compose nginx обращается к `api:8080`. Команда `docker compose down` останавливает проект.

## Данные

Таблица `editions` создаётся при первом запуске PostgreSQL на пустом томе. Пароль для локального стенда при необходимости задайте переменной `DB_PASSWORD` до запуска. Сохранность записи можно проверить после пересоздания контейнеров.

```sh
docker compose exec -T db psql -U piano -c "INSERT INTO editions VALUES (3,'Вальс',140) ON CONFLICT DO NOTHING"
docker compose up -d --force-recreate --wait
curl -fsS http://127.0.0.1:18080/api/editions
```

## Передача образов

Для частного реестра на обоих хостах заранее настройте доверие к его сертификату и выполните `docker login`. На втором хосте нужен тот же коммит с `compose.yaml` и `deploy/catalog/init.sql`. Переменная `REGISTRY` задаёт адрес реестра без протокола.

```sh
export API_IMAGE="$REGISTRY/piano/api:$(git rev-parse HEAD)"
export WEB_IMAGE="$REGISTRY/piano/web:$(git rev-parse HEAD)"
# Хост сборки
docker compose build
docker compose push api web
# Второй хост с теми же значениями API_IMAGE и WEB_IMAGE
docker compose pull api web
docker compose up --no-build -d --wait
curl -fsS http://127.0.0.1:18080/api/editions
```

## Подготовка Ubuntu 24.04

Установите зависимости из `infra/ansible/requirements.txt`. В каталоге `infra/ansible` скопируйте `hosts.example.yml` в `inventory.local.yml` и укажите SSH-хост с доступом к sudo. Проверьте ключи хостов до запуска. На ВМ нужен доступ к репозиторию. Для SSH укажите переменную `catalog_key` с путём к ключу для чтения на ВМ. Зашифрованные переменные передаются через `--ask-vault-pass -e @vault.yml` с файлом за пределами проекта.

```sh
ansible-playbook -i inventory.local.yml checkout.yml -e "catalog_repo=$REPO_URL" -e catalog_ref=replay/ansible
```

Для повторной проверки только получения исходников на хосте с Git передайте `-e '{"catalog_install_docker":false}'`. Проект останется в `~/pianoforma` пользователя SSH. Доступ к Docker требует sudo или отдельно настроенных прав.

## Первый выпуск

```sh
git clone --branch replay/v0.1.0 "$REPO_URL" pianoforma
cd pianoforma
make dev
```

В конце запуска `make dev` печатает ответ каталога. Повторный запуск оставляет именованный том на месте. `make down` удаляет контейнеры и сеть, `make check` проверяет исходники и конфигурацию без запуска контейнеров.

## Каталог в K3s

В локальном кластере с Ingress и классом хранения по умолчанию загрузите образы `piano-replay-api:dev` и `piano-replay-web:dev` на каждый узел. Следующие две команды нужны при первой установке. Сохраните резервную копию пароля в хранилище секретов.

```sh
kubectl create namespace catalog
openssl rand -hex 32 | tr -d '\n' | kubectl -n catalog create secret generic catalog-db --from-file=password=/dev/stdin
```

```sh
kubectl apply -k deploy/catalog
kubectl -n catalog rollout status deployment/api
kubectl -n catalog rollout status deployment/web
kubectl -n catalog get pods,pvc -o wide
curl -fsS -H 'Host: catalog.localhost' "http://$INGRESS_ADDR/api/editions"
```

Настройки соединения хранятся в ConfigMap и Secret. Реплики API и web по возможности размещаются на разных узлах. Единственный том PostgreSQL ограничивает переносимость базы при отказе узла.

## Переключение версий

Перед сборкой запустите `docker compose pull db`. На обоих тегах можно собрать образы через `docker compose build` и сохранить их с уникальными именами. Порядок ниже предполагает рабочее дерево с тегом `replay/v0.2.0` и отдельный каталог для первой версии.

```sh
old=$(git rev-parse 'replay/v0.1.0^{}')
git worktree add --detach .local/first "$old"
API_IMAGE=piano-api:$old WEB_IMAGE=piano-web:$old docker compose -f .local/first/compose.yaml build
mkdir -p .local/releases
docker save -o ".local/releases/$old.tar" "piano-api:$old" "piano-web:$old"
(cd .local/releases && sha256sum "$old.tar" > "$old.tar.sha256")
make package
make activate REV="$old"
make activate
make activate REV="$old"
```

Один и тот же запрос `/api/editions?sort=duration` на исходном наборе данных даёт "Прелюдию", затем "Этюд", затем снова "Прелюдию" первой строкой. Оба выпуска читают одну схему базы.

## Учётная запись выпуска

Роль `rollout` ограничена двумя Deployment в `catalog`. Она не позволяет прочитать пароль базы напрямую. Право менять шаблон пода всё равно даёт доступ к его переменным, поэтому выдавайте эту роль только доверенному раннеру. Установите привязку отдельно с правами администратора.

```sh
kubectl -n catalog apply -f deploy/catalog/access.yaml
kubectl auth can-i patch deployment/api -n catalog --as=system:serviceaccount:catalog:release
kubectl auth can-i get secrets -n catalog --as=system:serviceaccount:catalog:release
```

## Доставка сборки

CI сохраняет пару образов и контрольную сумму на 14 дней. Доставка включается для push в защищённую `main` при заданном `REGISTRY`. Для окружения `demo` нужны `INGRESS_ADDR`, секреты `REGISTRY_USER`, `REGISTRY_PASSWORD` и `CLUSTER_CONFIG` с доступом от имени `catalog:release`. Используйте изолированный раннер `piano-deploy` с Docker и kubectl, а также настроенный на узлах доступ к реестру для чтения. После первой установки приложение получает образы по digest. Пайплайн последовательно дожидается готовности API и web и проверяет маршрут через Ingress.
