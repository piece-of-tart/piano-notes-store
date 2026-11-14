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

.PHONY: package activate

REV ?= $(shell git rev-parse --verify HEAD)
export API_IMAGE := piano-api:$(REV)
export WEB_IMAGE := piano-web:$(REV)

package:
	docker compose build
	mkdir -p .local/releases
	docker save -o .local/releases/$(REV).tar $(API_IMAGE) $(WEB_IMAGE)
	cd .local/releases && sha256sum $(REV).tar > $(REV).tar.sha256

activate:
	cd .local/releases && sha256sum -c $(REV).tar.sha256
	docker load -i .local/releases/$(REV).tar
	docker compose up --no-build --pull never --wait --wait-timeout 120
	curl --fail --silent --show-error --retry 10 --retry-connrefused --retry-delay 1 "http://127.0.0.1:$(WEB_PORT)/api/editions?sort=duration"
