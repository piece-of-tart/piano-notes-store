# Разработка Pianoforma

Рабочая платформа — Linux. Для запуска витрины достаточно Git, GNU Make, Bash, curl и Docker с Compose v2. Команда `make` показывает справку. Все команды на этой странице выполняются в корне репозитория.

## Быстрый старт

```bash
make dev
make logs
```

Откройте http://127.0.0.1:8080. Другой порт можно задать командой `API_PORT=8081 make dev`. nginx отдаёт сборку React и передаёт запросы `/api/` и `/media/images/` сервису API. Публичная проверка `/live` подтверждает наличие веб-сборки. Внутренние `/ready` API и `/metrics` снаружи закрыты. `make stop` останавливает стенд, сохраняя тома.

Перед первым локальным запуском Vite установите зависимости через `npm --prefix web ci`. Для разработки клиента на работающем стенде выполните `npm --prefix web run dev`. Если поменяли порт, передайте Vite адрес входа, например `PIANO_API_URL=http://127.0.0.1:8081 npm --prefix web run dev`.

## Локальная среда

Для тех же проверок, что в CI, нужны Go, компилятор C для детектора гонок, Node.js и npm. Версии Go и Node.js для CI зафиксированы в [.go-version](../.go-version) и [.node-version](../.node-version), минимальная версия Go для приложения — в [go.mod](../go.mod). Для полной проверки на Debian или Ubuntu установите также системные зависимости.

```bash
sudo apt-get install -y build-essential poppler-utils util-linux imagemagick fonts-liberation nginx jq python3 python3-venv unzip xz-utils
make deps tools security-tools infra-tools
(cd web && npx playwright install --with-deps chromium)
make check test race
```

`make deps` устанавливает зависимости из go.mod и package-lock.json. `make tools` собирает закреплённый в [Makefile](../Makefile) golangci-lint в версионный подкаталог `.local/bin/`. Можно указать абсолютный путь к уже установленному исполняемому файлу через `GOLANGCI_LINT`. Установка VersityGW для репетиции восстановления выполняется при первом запуске нужной цели. Для своего исполняемого файла задайте `VERSITYGW`.

Для установки `security-tools` и `infra-tools` нужны Linux amd64, Python 3.11+ и доступ к сети. Проверки используют локальные инструменты из `.local/tools` и виртуальную среду `.local/ansible`. Terraform проверяется с `-backend=false`, Ansible отрисовывает параметры локально. Платные машины для этих команд не нужны.

## Профили сборки

| Команда | Результат |
|---|---|
| `make development` | Пять команд Go с обычными флагами в `.local/dev/` |
| `make debug` | Отладочные версии в `.local/debug/` с отключёнными оптимизациями и встраиванием функций, клиент без минификации с картами исходников в `.local/debug/web` |
| `make backend` или `make api` | Пять отдельных файлов в `.local/bin/` с `CGO_ENABLED=0`, `-trimpath`, без отладочных таблиц |
| `make web` | Проверка TypeScript и сборка Vite в `web/dist/` |
| `make production` | Обе части выпуска, без запуска и изменения БД |

В локальном окружении с пустыми хранилищами вместо полного `make dev` можно запустить только базу и S3, а команды Go — с хоста. Выберите отдельный Compose-проект и свободные порты для независимого стенда. Пример использует стандартные подключения, поэтому сначала остановите другие экземпляры на этих портах.

```bash
export COMPOSE_PROJECT_NAME=pianoforma-local
docker compose up -d --wait --build db storage
make development
.local/dev/migrate
.local/dev/seed -init-storage
.local/dev/migrate -strict
.local/dev/admin sales status
```

Запустите `.local/dev/api`, `.local/dev/worker` и `npm --prefix web run dev` в разных терминалах. Остановите процессы, затем выполните `docker compose -p pianoforma-local down`. Системные инструменты обработки файлов нужны только `worker` и `seed`.

Бинарники читают `DATABASE_URL` и при необходимости `PGPASSWORD`. Для окружений с объектным хранилищем используются `STORAGE_ADDR`, `STORAGE_USER`, `STORAGE_PASSWORD`, `STORAGE_REGION`, `STORAGE_BUCKET` и `STORAGE_TLS`. Переменные `LISTEN` и `SIM_SECRET` относятся к API. Пакет данных берётся из `SEED_ROOT` (обычно `seed/`). Параметр `-init-storage` явно разрешает создать демонстрационный бакет. Для рабочего окружения бакет готовят отдельно. Операторские команды `admin sales`, `admin reconcile`, `admin grant` и миграции работают без S3.

`APP_ENV=development` и `APP_ENV=test` включают имитацию платежей. На общем учебном стенде с `APP_ENV=demo` задайте собственный `SIM_SECRET`. При `APP_ENV=production` API отказывается запускаться с учебными учётными записями. Ключ длиной от 32 байт используется для подписания ссылок. Загрузка демоаккаунтов, имитация платежей и создание новых платных заказов в этом режиме отключены до интеграции с платёжным провайдером.

### Изменения схемы и контракта

Добавляйте миграции последовательно в [internal/migrations/sql](../internal/migrations/sql) с новым трёхзначным номером и обновляйте версию в [schema](../internal/migrations/schema). Редактирование уже применённого SQL приведёт к расхождению SHA-256. Сначала выкладывайте совместимые расширения, затем код. Удаляйте старые поля после окна отката. На старой схеме с числовыми обложками после первой фазы `migrate` нужен однократный импорт, затем `migrate -strict` проверяет согласованность ссылок. Сначала проверьте переход на копии данных.

При изменении [OpenAPI](../contracts/openapi.yaml) обновите примеры и выполните `make generate contracts`. Проверка сравнивает сгенерированные типы и схему. Для форматирования есть `make fmt`, для проверки без записи — `make fmt-check`. `make lint` выполняет ещё go vet и golangci-lint для обоих вариантов сборки тестов, [границы зависимостей Go](../deploy/ci/boundaries.py), ESLint и проверку типов. `make check` добавляет контракт, сборку выпуска, проверку Compose и синтаксиса скриптов.

## Как выбрать тесты

| Команда | Область |
|---|---|
| `make test` или `make unit` | Go и Vitest без PostgreSQL, S3 и Docker |
| `make race` | Модульные тесты Go с детектором гонок |
| `make cover` или `make coverage` | Go в `.local/coverage.out` и `.local/coverage.html`, Vitest в `web/coverage/index.html` и `web/coverage/lcov.info` |
| `make fuzz FUZZ_TIME=30s FUZZ_WORKERS=2` | Ограниченный по времени поиск ошибок в парсере MIDI |
| `make integration` | Чистый каталог, затем реальные БД, S3, API, обработчик и CLI с детектором гонок в тестах Go |
| `make smoke` | Веб-сборка за nginx, прямые ссылки, каталог, статья, WebP и закрытые служебные пути |
| `make e2e` | Та же проверка входа и Playwright в настольном и мобильном Chromium |
| `make restore-sandbox` | [Репетиция восстановления](recovery.md) на временной копии демонабора |
| `make security` | Целостность модулей, govulncheck, аудит npm, проверка незакоммиченных и отслеживаемых файлов Gitleaks |
| `make infra-check` | actionlint с ShellCheck, Ruff, Terraform с тестовыми провайдерами, проверка Ansible, Kustomize, Helm и сценариев доставки |
| `make ci` | Проверки, тесты, покрытие, фаззинг и все полные песочницы последовательно |

Независимые модульные тесты Go используют `t.Parallel()`. Реальную инфраструктуру подключают тесты с `//go:build integration`, остальные тесты отделены условием `!integration`. Поддерживайте тесты в пакете модуля, а проверки публичного HTTP-контракта в [tests/api](../tests/api). Сценарии с изменением состояния должны создавать собственные записи и не зависеть от порядка выполнения. Для точечного запуска браузера можно передать аргументы Playwright.

```bash
make e2e E2E_ARGS='--project=desktop pause.spec.ts'
```

[Сценарий песочницы](../deploy/test-stack.sh) создаёт отдельный проект Compose с временными томами, паролями и адресами на 127.0.0.1. Запускать `make dev` перед тестами не нужно. Go использует `-count=1 -p=1 -parallel=1`, Playwright — один процесс. Для проверки API обращения идут напрямую, для браузера — через локальный nginx с [общим серверным блоком](../deploy/nginx/nginx.conf). Логи служб при сбое выводятся перед очисткой. Артефакты браузера лежат в `web/test-results/qa*/`.

Параметры `NGINX` и `NGINX_MIME_TYPES` позволяют выбрать исполняемый файл и таблицу MIME nginx. `CHROMIUM_PATH` задаёт уже установленный Chromium. Если образы PostgreSQL и VersityGW уже есть локально и менять их не требуется, `TEST_STORAGE_IMAGE=pianoforma-storage:latest make integration` запускает стенд без сборки и скачивания образов. Выбирайте доверенный образ текущей версии.

При принудительной остановке хоста автоматическая очистка может не выполниться. Сопоставьте имя `pianoforma-qa…` из начала журнала с `docker compose ls -a`. Перед удалением данных проверьте принадлежность ресурсов конкретному тестовому запуску. Стандартную базу разработки эта процедура не затрагивает.


## Покрытие выполняемых программ

`make integration` отдельно собирает пять Go-программ с детектором гонок и счётчиками покрытия. После завершения тестов скрипт останавливает worker и API, проверяет их код выхода и сохраняет результаты в `.local/coverage-integration/qa…/`. Имя каталога печатается в журнале. В GitHub Actions отчёты доступны в артефакте `integration-coverage` семь дней.

- `packages.html` показывает исполнение кода внутри интеграционных тестов Go в самих пакетах.
- `services.html` отражает работу запущенных API, worker, CLI, мигратора и импортёра. Данные собирает Go через `GOCOVERDIR`, затем `go tool covdata` переводит их в текстовый профиль.
- `make cover` независимо формирует покрытие unit-тестов Go и Vitest. Playwright не инструментирует клиент для Vitest. Доли покрытия разных запусков не складываются.

При анализе начните с непроверенного условия доступа, ошибки записи или выхода из транзакции. Дополните соответствующий тест и повторите тот же профиль. Для замера скорости используйте сборку без счётчиков и детектора гонок.
