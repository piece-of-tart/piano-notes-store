# Локальный Rocket.Chat

Используйте отдельный кластер с CNI, поддерживающим NetworkPolicy, и классом хранения по умолчанию. Оба тома по 5 Gi требуют записи с одного узла. Версии Rocket.Chat 8.9.0 и MongoDB 8.0.34 зафиксированы в манифестах. Для [ветки 8.x](https://docs.rocket.chat/v1/docs/guidelines-for-updating-rocketchat) нужна MongoDB начиная с 8.0.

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
