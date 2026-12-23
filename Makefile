SHELL := /bin/bash
.DEFAULT_GOAL := help
# Keep the stateful suites in order even when the caller uses make -j.
.NOTPARALLEL: ci
.PHONY: help dev stop logs seed deps tools api backend web development debug production \
        generate contracts fmt fmt-check lint lint-go lint-web check test unit race \
        coverage cover fuzz integration smoke e2e restore-check restore-sandbox ci

API_PORT ?= 8080
PROGRAMS := api worker migrate seed admin
COMMANDS := $(addprefix ./cmd/,$(PROGRAMS))
GO_PACKAGES := ./cmd/... ./contracts/... ./internal/...
INTEGRATION_PACKAGES := $(GO_PACKAGES) ./tests/...
GO_FLAGS := -buildvcs=false -mod=readonly
LINT_VERSION := v2.16.0
GOLANGCI_LINT ?= .local/bin/$(LINT_VERSION)/golangci-lint
VERSITYGW ?= .local/versitygw
FUZZ_TIME ?= 15s
FUZZ_WORKERS ?= 2
E2E_ARGS ?=

help: ## Показать команды разработки
	@awk 'BEGIN {FS = ":.*## "} /^[a-z0-9-]+:.*## / {printf "  %-19s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

dev: ## Собрать и запустить демонстрационный стенд
	docker compose --profile app up -d --build --wait --wait-timeout 300
	@curl -fsS --noproxy '*' --max-time 3 --retry 30 --retry-delay 1 --retry-all-errors \
		'http://127.0.0.1:$(API_PORT)/api/scores?limit=1' >/dev/null
	@curl -fsS --noproxy '*' --max-time 5 http://127.0.0.1:$(API_PORT)/ >/dev/null
	@echo "Pianoforma · http://127.0.0.1:$(API_PORT)"

stop: ## Остановить демонстрационный стенд с сохранением данных
	docker compose --profile app down

logs: ## Следить за журналами nginx, API и обработчика
	docker compose --profile app logs -f web api worker

seed: ## Загрузить демонстрационный каталог
	docker compose --profile app run --rm seed

deps: ## Установить зависимости Go и npm
	go mod download
	npm --prefix web ci --no-fund --no-audit

tools: $(GOLANGCI_LINT) ## Подготовить закреплённую версию golangci-lint
	$(GOLANGCI_LINT) --version

.local/bin/$(LINT_VERSION)/golangci-lint:
	GOBIN="$(abspath $(@D))" go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@$(LINT_VERSION)

.local/versitygw:
	GOBIN="$(abspath $(@D))" go install github.com/versity/versitygw/cmd/versitygw@v1.0.17

api: backend ## Собрать серверную часть, совместимость с прежней командой

backend: ## Собрать пять отдельных программ Go в .local/bin
	@mkdir -p .local/bin
	CGO_ENABLED=0 go build $(GO_FLAGS) -trimpath -ldflags="-s -w" -o .local/bin/ $(COMMANDS)

web: ## Собрать клиент в web/dist
	npm --prefix web run build

development: ## Собрать Go с обычными флагами в .local/dev
	@mkdir -p .local/dev
	go build $(GO_FLAGS) -o .local/dev/ $(COMMANDS)

debug: ## Собрать Go для отладчика и клиент с картами исходников в .local/debug
	@mkdir -p .local/debug
	go build $(GO_FLAGS) -gcflags="all=-N -l" -o .local/debug/ $(COMMANDS)
	npm --prefix web run build:debug -- --outDir "$(abspath .local/debug/web)"

production: backend web ## Собрать сервер и клиент для выпуска

generate: ## Обновить типы TypeScript из OpenAPI
	npm --prefix web run generate

contracts: ## Проверить примеры и актуальность типов API
	npm --prefix web run contracts

fmt: ## Отформатировать Go и веб-клиент
	gofmt -w cmd contracts internal tests
	npm --prefix web run fmt

fmt-check: ## Проверить форматирование без изменений файлов
	@files=$$(gofmt -l cmd contracts internal tests) && { test -z "$$files" || { echo "$$files"; exit 1; }; }
	npm --prefix web run fmt:check

lint-go: $(GOLANGCI_LINT)
	python3 deploy/ci/boundaries.py
	go vet $(GO_FLAGS) $(GO_PACKAGES)
	go vet $(GO_FLAGS) -tags=integration $(INTEGRATION_PACKAGES)
	$(GOLANGCI_LINT) run $(GO_PACKAGES)
	$(GOLANGCI_LINT) run --build-tags=integration $(INTEGRATION_PACKAGES)

lint-web:
	npm --prefix web run lint
	npm --prefix web run typecheck

lint: fmt-check lint-go lint-web ## Проверить стиль, типы и статический анализ

check: contracts lint production ## Проверить проект и собрать выпуск
	docker compose --profile app config --quiet
	@for script in deploy/*.sh deploy/*/*.sh; do bash -n "$$script" || exit 1; done

test: unit ## Запустить модульные тесты

unit: ## Запустить Go и Vitest без внешних сервисов
	go test $(GO_FLAGS) $(GO_PACKAGES)
	npm --prefix web test

race: ## Проверить модульные тесты Go с детектором гонок
	go test $(GO_FLAGS) -race $(GO_PACKAGES)

coverage: cover ## Получить отчёты о покрытии Go и TypeScript

cover: ## Получить отчёты в .local/ и web/coverage/
	@mkdir -p .local
	go test $(GO_FLAGS) -covermode=atomic -coverprofile=.local/coverage.out $(GO_PACKAGES)
	go tool cover -func=.local/coverage.out | tail -1
	go tool cover -html=.local/coverage.out -o .local/coverage.html
	npm --prefix web run coverage

fuzz: ## Проверить парсер MIDI в течение FUZZ_TIME
	go test $(GO_FLAGS) -run='^$$' -fuzz='^FuzzParseMIDI$$' -fuzztime=$(FUZZ_TIME) -parallel=$(FUZZ_WORKERS) ./internal/media

integration: ## Проверить пакеты и процессы с race и покрытием в отдельном стенде
	bash deploy/test-stack.sh integration

smoke: production ## Проверить клиент, прокси и API в отдельном стенде
	bash deploy/test-stack.sh smoke

e2e: production ## Проверить Chromium в отдельном стенде, фильтры через E2E_ARGS
	bash deploy/test-stack.sh e2e $(E2E_ARGS)

restore-sandbox: production $(VERSITYGW) ## Проверить восстановление временного стенда
	VERSITYGW="$(VERSITYGW)" bash deploy/test-stack.sh restore-check

restore-check: production $(VERSITYGW) ## Проверить копию демостенда с сохранением архива
	VERSITYGW="$(VERSITYGW)" STORAGE_SOURCE=compose ./deploy/rehearse.sh

ci: check test race cover fuzz security infra-check integration restore-sandbox e2e ## Пройти весь набор локально

.PHONY: security-tools security infra-tools infra-check
export PATH := $(CURDIR)/.local/tools:$(CURDIR)/.local/ansible/bin:$(PATH)

security-tools: ## Установить govulncheck и Gitleaks в .local
	bash deploy/ci/tools.sh security

security: ## Проверить зависимости и секреты в рабочем дереве
	go mod verify
	go mod tidy -diff
	govulncheck -show verbose ./cmd/... ./internal/...
	npm --prefix web audit --audit-level=moderate
	bash deploy/ci/secrets.sh

infra-tools: ## Установить инструменты проверки инфраструктуры
	bash deploy/ci/tools.sh infra

infra-check: ## Проверить IaC, доставку и мониторинг без облака
	bash deploy/ci/check-infra.sh
