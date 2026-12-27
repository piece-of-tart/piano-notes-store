# Локальный Rocket.Chat

Используйте отдельный кластер с CNI, поддерживающим NetworkPolicy, и классом хранения по умолчанию. Оба тома по 5 Gi требуют записи с одного узла. Версии Rocket.Chat 8.9.0 и MongoDB 8.0.40 зафиксированы в манифестах. Для [ветки 8.x](https://docs.rocket.chat/v1/docs/guidelines-for-updating-rocketchat) нужна MongoDB начиная с 8.0.

В пустом пространстве имён `chat` один раз создайте пароли и ключ репликации. При необходимости до развёртывания добавьте отдельный Secret `chat-admin` из локального файла с полями `ADMIN_USERNAME`, `ADMIN_NAME`, `ADMIN_EMAIL` и `ADMIN_PASS`. Иначе при первом входе создайте администратора через мастер настройки.

```sh
bash labs/chat/secrets.sh
kubectl apply -k labs/chat
kubectl -n chat rollout status statefulset/mongo --timeout=300s
kubectl -n chat rollout status deploy/rocketchat --timeout=300s
kubectl -n chat get pods,pvc
kubectl -n chat port-forward svc/rocketchat 30080:3000
```

Откройте http://127.0.0.1:30080 и отправьте сообщение. Остановите проброс и перезапустите `kubectl -n chat rollout restart deployment/rocketchat`. После выхода нового пода в Ready восстановите проброс и проверьте историю канала. MongoDB хранит сообщения на `mongo-data`. Одноузловой replica set нужен для потока изменений и не защищает от потери тома. Файлы загружаются на `chat-uploads`.

## Доступ к чату в закрытой сети

Для Rocket.Chat 8.9.0 Community оставьте приложению доступ к MongoDB по TCP 27017, кластерному DNS по UDP и TCP 53 и проверке поддерживаемых версий по HTTPS на `releases.rocket.chat/v2/server/supportedVersions`. При полной блокировке внешних соединений сервер в этой конфигурации открывает каналы только для чтения. После изменения исходящих правил перезапустите Deployment и проверьте возможность отправки. IP-адреса сервиса обновляются. При ограничении исходящих соединений учитывайте текущие записи DNS или используйте правила по имени узла, если их поддерживает сетевой плагин.

После первоначальной настройки администратор может добавить обычного участника через `POST /api/v1/users.create` с ролью `user` и `joinDefaultChannels: true`. Войдите под этой учётной записью, откройте канал `#general`, отправьте сообщение и проверьте его по `GET /api/v1/channels.history` до и после перезапуска. Успешный ответ `/api/info` проверяет доступность процесса, но не права отправки сообщений.
