# Документация Pianoforma

[Запуск и демонстрационные аккаунты](../README.md) · [Проектный план](../PLAN.md) · [Состояние функций](status.md)

| Задача | Материалы |
|---|---|
| Начать разработку | [Профили, зависимости и тесты](development.md), [порядок внесения изменений](../CONTRIBUTING.md), [контракт HTTP](../contracts/openapi.yaml) |
| Разобраться в системе | [Схемы и границы](architecture.md), [архитектурные решения](adr/README.md), [модернизация и проверка результатов](modernization.md) |
| Управлять магазином | [Первый администратор, пользователи, заказы, аналитика и аудит](management.md) |
| Изменить витрину | [Редакция и медиатека](content.md), [пакет для первой установки](../seed/README.md), [каталог](catalog.md), [поиск](search.md) |
| Проверить пользовательские сценарии | [Приёмка](acceptance.md), [магазин](store.md), [пожелания](choice.md), [журнал](journal.md), [занятия](study.md), [планы](lesson-plan.md), [клавиатура](keyboard.md), [исполнение](performance-mode.md) |
| Подготовить стенд | [Две локальные ВМ](devops/local-vms.md), [Terraform и Ansible](devops/infrastructure.md), [сборка и Registry](devops/release.md), [K3s и CD](devops/kubernetes.md), [наблюдаемость](devops/monitoring.md) |
| Разобрать инцидент | [Операции и сверка](operations.md), [копия Compose](recovery.md), [аварийное восстановление K3s](devops/k8s-recovery.md), [условия коммерческого запуска](launch.md) |
| Подготовиться к защите | [Требования курса](devops/course.md), [план](../DEVOPS_PLAN.md), [отчёт и журналы проверок](devops/REPORT.md) |

Каталоги `design/`, `research/`, `audio/`, `journal/` и `store/` содержат материалы исследований и иллюстрации руководств. Публикуемый контент обслуживают PostgreSQL и закрытое S3. Исторический результат демонстрации содержит состав каталога и версии на момент измерения.
