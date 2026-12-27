# Документация Pianoforma

[Запуск и демонстрационные аккаунты](../README.md) - [Ограничения коммерческого запуска](launch.md)

| Задача | Материалы |
|---|---|
| Начать разработку | [Профили, зависимости и тесты](development.md), [порядок внесения изменений](../CONTRIBUTING.md), [контракт HTTP](../contracts/openapi.yaml) |
| Разобраться в системе | [Схемы и границы](architecture.md), [архитектурные решения](adr/README.md), [проверки при обновлении](modernization.md) |
| Управлять магазином | [Первый администратор, пользователи, заказы, аналитика и аудит](management.md) |
| Изменить витрину | [Редакция и медиатека](content.md), [пакет для первой установки](../seed/README.md), [каталог](catalog.md), [поиск](search.md) |
| Проверить пользовательские сценарии | [Приёмка](acceptance.md), [магазин](store.md), [пожелания](choice.md), [журнал](journal.md), [занятия](study.md), [план урока](lesson-plan.md), [клавиатура](keyboard.md), [исполнение](performance-mode.md) |
| Подготовить стенд | [Две локальные ВМ](devops/local-vms.md), [Terraform и Ansible](devops/infrastructure.md), [сборка и Registry](devops/release.md), [K3s и CD](devops/kubernetes.md), [наблюдаемость](devops/monitoring.md) |
| Разобрать инцидент | [Операции и сверка](operations.md), [копия Compose](recovery.md), [аварийное восстановление K3s](devops/k8s-recovery.md), [условия коммерческого запуска](launch.md) |
| Проверить звук и интерфейс | [Динамика исполнения](piano-voicing.md), [доступность читалки](accessibility.md), [происхождение иллюстраций](design.md#материалы) |

Публикации и изображения хранятся в PostgreSQL и закрытом S3. Снимки в руководствах и записи в [журнале проверок](acceptance.md) показывают состояние каталога на момент съёмки или измерения.
