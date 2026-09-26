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

Для частного реестра на обоих хостах заранее настройте доверие к его сертификату и выполните `docker login`. На втором хосте нужен тот же коммит с `compose.yaml` и `deploy/db/init.sql`. Переменная `REGISTRY` задаёт адрес реестра без протокола.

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
