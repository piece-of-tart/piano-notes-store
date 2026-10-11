.PHONY: dev check down

WEB_PORT ?= 18080
export WEB_PORT

dev:
	docker compose up --build --wait --wait-timeout 120
	curl --fail --silent --show-error --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:$(WEB_PORT)/api/editions

check:
	go vet ./...
	go test ./...
	node --check web/app.js
	cd web && node build.mjs
	docker compose config --quiet

down:
	docker compose down
