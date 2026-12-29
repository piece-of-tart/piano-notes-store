SHELL := /bin/bash
.DEFAULT_GOAL := dev
.PHONY: dev stop logs seed deps api web check generate contracts test integration e2e restore-check
API_PORT ?= 8080

dev:
	docker compose --profile app up -d --build
	@curl -fsS --noproxy '*' --max-time 3 --retry 20 --retry-delay 1 --retry-all-errors http://127.0.0.1:$(API_PORT)/ready
	@echo "Pianoforma · http://127.0.0.1:$(API_PORT)"

stop:
	docker compose --profile app down

logs:
	docker compose --profile app logs -f api worker

seed:
	docker compose --profile app run --rm seed

deps:
	npm --prefix web ci --no-fund --no-audit
	go mod download

api:
	@mkdir -p .local
	go build -buildvcs=false -o .local/piano ./cmd/piano

web:
	npm --prefix web run build

generate:
	cd web && node_modules/.bin/openapi-typescript ../contracts/openapi.yaml -o src/api.d.ts

contracts:
	@mkdir -p .local
	cd web && node validate.mjs && node_modules/.bin/openapi-typescript ../contracts/openapi.yaml -o ../.local/api.d.ts
	diff -u web/src/api.d.ts .local/api.d.ts

check: contracts
	@test -z "$$(gofmt -l cmd contracts internal tests)" || { gofmt -l cmd contracts internal tests; exit 1; }
	go vet -buildvcs=false ./cmd/... ./contracts/... ./internal/... ./tests/...
	cd web && node_modules/.bin/prettier --check src tests && node_modules/.bin/eslint src tests
	docker compose --profile app config --quiet
	$(MAKE) api web

test:
	go test -buildvcs=false -race ./cmd/... ./contracts/... ./internal/... ./tests/...
	npm --prefix web test

integration: api
	bash deploy/test-stack.sh integration

e2e: api web
	bash deploy/test-stack.sh e2e

restore-check: api web
	STORAGE_SOURCE=compose ./deploy/rehearse.sh
