# Pianoforma

Каталог нот для фортепиано.

## Каталог

```sh
go test ./...
docker build --target api -t piano-api:dev .
docker run --rm -d --name piano-test --cpus=0.5 -p 127.0.0.1:18080:8080 piano-api:dev
curl -fsS http://127.0.0.1:18080/api/editions
docker stop piano-test
```

## Витрина

Команда `docker compose up -d --build` собирает два образа. Откройте http://127.0.0.1:18080/ или задайте другой `WEB_PORT`. Браузер запрашивает `/api/editions` на том же хосте. В сети Compose nginx обращается к `api:8080`. Команда `docker compose down` останавливает проект.
