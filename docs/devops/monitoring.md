# Мониторинг и логи Pianoforma

Конфигурация [deploy/monitoring](../../deploy/monitoring) рассчитана на учебный K3s с установленными сетевыми политиками и классом хранения `local-path`. Подготовьте мониторинг после [создания узлов](infrastructure.md) и пространства `pianoforma`, чтобы история включала первый запуск и обновления. Установка требует административных прав на кластер. Не передавайте их обычному CD приложения.

| Компонент | Назначение |
|---|---|
| kube-prometheus-stack | Prometheus Operator, Prometheus, Alertmanager, Grafana, kube-state-metrics и node-exporter на каждом узле |
| [ServiceMonitor](../../deploy/monitoring/api.yaml) | Сбор внутреннего `/metrics` с каждого экземпляра API на порту `http` каждые 15 секунд |
| [Дашборд](../../deploy/monitoring/pianoforma.json) | Здоровье кластера, отдельные ряды для каждой ВМ, HTTP, обработка файлов и платежи |
| [Правила](../../deploy/monitoring/rules.yaml) | Пауза продаж, просроченные заказы, очереди, доступность API, реплики, узлы, сбор метрик и диски |
| [Alloy](../../deploy/monitoring/config.alloy) и [Loki](../../deploy/monitoring/loki.yaml) | Потоки stdout и stderr контейнеров API и обработчика в пространстве приложения |

## Проверка до установки

Из корня проекта запустите `bash deploy/monitoring/check.sh`. Нужны Bash, curl, sha256sum, Python 3 с PyYAML, Helm 3, kubectl и kubeconform. Первый запуск загружает чарты по [закреплённым ссылкам с SHA-256](../../deploy/monitoring/charts.lock) и схемы Kubernetes. Кеш находится в `.local/monitoring/`. Скрипт проверяет отрисованные Helm и Kustomize, включая ресурсы оператора по определениям из того же чарта, соответствие меток и порта API. Доступ к кластеру не нужен.

Расширенная проверка `bash deploy/monitoring/check.sh --full` дополнительно использует `promtool`, `amtool`, `loki` и `alloy` из PATH. Она проверяет PromQL панелей, правила, конфигурацию уведомлений и журналов, воспроизводит переход от двух реплик с разными показаниями к одному уведомлению и снятию алерта. Локально проверено с Helm 3.19.2, kubeconform 0.7.0, Prometheus 3.17.0, Alertmanager 0.35.1, Loki 3.7.11 и Alloy 1.23.0. Успешно проверены 71 ресурс, 8 правил и 22 запроса.

## Установка

Выберите доверенные `KUBECONFIG` и `KUBE_CONTEXT`. Подготовьте закрытые файлы с уникальным паролем Grafana и HTTPS-адресом приёмника [webhook Alertmanager](https://prometheus.io/docs/alerting/latest/configuration/#webhook_config). Для первого запуска задайте пути в `GRAFANA_PASSWORD_FILE` и `ALERT_WEBHOOK_FILE`. Файлы должны содержать только значение без завершающего перевода строки. Команды создают новые секреты. При обновлении существующие секреты можно использовать повторно.

```bash
kubectl --context "$KUBE_CONTEXT" get nodes
kubectl --context "$KUBE_CONTEXT" create namespace monitoring
kubectl --context "$KUBE_CONTEXT" -n monitoring create secret generic piano-grafana \
  --from-literal=admin-user=admin --from-file=admin-password="$GRAFANA_PASSWORD_FILE"
kubectl --context "$KUBE_CONTEXT" -n monitoring create secret generic piano-notifications \
  --from-file=url="$ALERT_WEBHOOK_FILE"
bash deploy/monitoring/install.sh
```

[Скрипт](../../deploy/monitoring/install.sh) ограничивает входящий трафик в сервисы мониторинга, устанавливает три релиза Helm и ждёт запуска управляемых StatefulSet. Для повторного запуска используйте тот же скрипт. Перед сменой версии оператора проверьте порядок обновления CRD в документации соответствующего чарта. Helm при обычном upgrade сохраняет ранее установленные CRD. Сервисы доступны внутри кластера. Для работы оператора запустите в отдельных терминалах пробросы на localhost.

```bash
kubectl --context "$KUBE_CONTEXT" -n monitoring port-forward svc/stack-grafana 3000:80
kubectl --context "$KUBE_CONTEXT" -n monitoring port-forward svc/monitoring-prometheus 9090:9090
kubectl --context "$KUBE_CONTEXT" -n monitoring port-forward svc/monitoring-alertmanager 9093:9093
```

Один экземпляр Prometheus хранит до семи дней метрик с лимитом 8 GB на томе 12 GiB. Loki работает одним процессом с хранением 72 часа на томе 5 GiB. Alertmanager использует 1 GiB. Локальные PVC зависят от узла и доступного места на его файловой системе. Дашборд и источники Grafana восстанавливаются из Git, изменения через UI могут пропасть при перезапуске. Для большого кластера отдельно планируйте отказоустойчивое хранилище, реплики и долговременное хранение. Прямой доступ к Loki без аутентификации ограничен [сетевой политикой](../../deploy/monitoring/access.yaml). Не публикуйте его через Ingress.

## Проверка на стенде

1. В [Prometheus Targets](http://127.0.0.1:9090/targets) проверьте состояние `UP` у kube-state-metrics, node-exporter для каждого узла и всех реплик API. Сравните результат `count by (node) (up{job="node-exporter"} == 1)` со списком `kubectl get nodes`. Результат `kube_node_info unless on(node) (up{job="node-exporter"} == 1)` должен быть пустым при работающем kube-state-metrics.
2. Откройте в [Grafana](http://127.0.0.1:3000/d/pianoforma) интервал, включающий запуск и обновление. Покажите состояние узлов, число требуемых и доступных реплик, перезапуски и фазы PVC. На следующем экране оставьте видимыми имена узлов, интервал, CPU, RAM, занятое и доступное место для `/`, `/srv/piano-registry` и `/var/lib/rancher/k3s/storage`. Отдельные диски показываются на тех узлах, где они смонтированы. Для другой разметки скорректируйте пути в правилах и панели.
3. Проверьте раздел приложения. Для общей БД берётся максимум показаний реплик. Счётчики HTTP и ошибок оплаты накапливаются отдельно в процессах, поэтому используются суммы скоростей или приращений. Значение `piano_sales_paused` равно 1 при ручной паузе или отключённом симуляторе. В рабочем режиме снятие ручной паузы не откроет продажи. Отдельно проверить ручной переключатель можно в [панели магазина](../management.md) или командой `admin sales status`.

### Пауза и восстановление

Используйте только разрешённый учебный стенд с работающей симуляцией. Задайте `REGISTRY`, `HOST`, `RELEASE` с путём к текущему release.json и те же параметры доступа к кластеру. Убедитесь, что продажи открыты и оператор не планировал другую паузу.

```bash
python3 deploy/cluster.py admin --release "$RELEASE" --host "$HOST" --admin sales status
python3 deploy/cluster.py admin --release "$RELEASE" --host "$HOST" --admin sales pause
```

В [Prometheus Alerts](http://127.0.0.1:9090/alerts) дождитесь перехода `PianoSalesPaused` от pending к firing после минуты непрерывной паузы. Проверьте [Alertmanager](http://127.0.0.1:9093) и приёмник webhook. Первое уведомление имеет дополнительное окно группировки 15 секунд. Даже при сбое доставки обязательно верните исходное состояние.

```bash
python3 deploy/cluster.py admin --release "$RELEASE" --host "$HOST" --admin sales resume
python3 deploy/cluster.py admin --release "$RELEASE" --host "$HOST" --admin sales status
```

Дождитесь нуля в метрике, снятия алерта и сообщения `resolved` на стороне приёмника. В отчёт добавьте реальные времена и снимки обеих фаз без URL получателя.

### Поиск запроса в Loki

Сохраните `X-Request-ID` из ответа на запрос к общедоступному каталогу.

```bash
curl -fsS -D - -o /dev/null "https://$HOST/api/scores?limit=1" | grep -i '^x-request-id:'
kubectl --context "$KUBE_CONTEXT" -n pianoforma get pods -l app.kubernetes.io/name=api
```

В Grafana Explore выберите Loki. Подставьте значение заголовка в запрос, найдите метку `pod`, затем добавьте точное имя пода в селектор.

```logql
{namespace="pianoforma", container="api"} | json | request_id="REQUEST_ID"
{namespace="pianoforma", pod="POD_NAME"} | json | request_id="REQUEST_ID"
{namespace="pianoforma", container="worker"} | json | event="worker_ready"
```

Alloy читает логи через API Kubernetes в пределах одного namespace, без доступа к каталогам хоста. Он оставляет уровень, событие, идентификатор запроса, шаблон маршрута, статус и длительность. Идентификаторы запросов остаются в записи, чтобы число индексированных потоков не росло с количеством запросов. При пустом результате проверьте интервал времени, логи `deployment/alloy`, доступ к `pods/log`, готовность `statefulset/loki` и подключение источника в Grafana.

## Результаты локальной проверки 31 декабря 2026 года

[Протокол измерений](evidence/monitoring.txt) получен в k3d на K3s v1.35.5+k3s1. Оба узла работали в контейнерах одного компьютера. Метрики диска здесь относятся к `/var/lib/rancher/k3s`. На отдельных ВМ нужно заново проверить ряд каждой машины и точки монтирования её дисков.

В [отдельной проверке на двух ВМ KVM](local-vms.md) те же запросы панелей Grafana вернули по два ряда для CPU, памяти, занятого и доступного места на корневых разделах. Проверка повторена после остановки и возврата агента.

- Установлены три релиза Helm. Grafana подключилась к Prometheus и Loki. На панелях видны [реплики и тома](evidence/16-cluster.png), [метрики обоих узлов](evidence/17-nodes.png), [запросы к API](evidence/18-api.png) и [состояние продаж](evidence/19-sales.png).
- Все восемь правил вычислялись без ошибок. При паузе продаж алерт появился в [Prometheus](evidence/19-prom-firing.png) и [Alertmanager](evidence/19-am-firing.png). После возобновления продаж [алерт снят](evidence/19-prom-resolved.png). Временный HTTP-приёмник внутри кластера получил `firing` и `resolved` для `PianoSalesPaused` и `PianoAPIUnavailable`. Все четыре POST завершились кодом 204. Внешних отправок не было.
- В [Loki](evidence/20-logs.png) найден запрос `GET /api/scores` со статусом 200 по идентификатору запроса и имени пода. Отдельно проверено событие `worker_ready` у обработчика.
