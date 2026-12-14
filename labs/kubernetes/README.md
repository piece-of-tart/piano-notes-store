# Восстановление реплик nginx

В изолированном кластере с настроенным kubeconfig выполните из корня проекта следующие команды.

```sh
kubectl apply -k labs/kubernetes
kubectl -n training wait --for=jsonpath='{.status.readyReplicas}'=3 rs/nginx --timeout=120s
kubectl -n training get pods -o wide
pod=$(kubectl -n training get pod -l app=nginx -o jsonpath='{.items[0].metadata.name}')
kubectl -n training delete pod "$pod"
kubectl -n training get pods -o wide
kubectl -n training scale rs/nginx --replicas=5
kubectl -n training get rs nginx -w
```

Для доступа к Kubernetes Dashboard используйте учётную запись `training:observer` только с правами чтения в этом пространстве имён. Выпустите токен командой `kubectl -n training create token observer --duration=10m` в отдельном терминале. Открывайте Dashboard только через локальный проброс порта.

В таблице подов проверьте имя замены, в ReplicaSet дождитесь пяти готовых экземпляров. Проброс `kubectl -n training port-forward svc/nginx 18081:80` открывает http://127.0.0.1:18081/.
