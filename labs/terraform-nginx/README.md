# Лабораторная работа с nginx

Нужны Terraform 1.12.2 и локальный Docker с сокетом `/var/run/docker.sock`. Каталог имеет собственное состояние. Провайдер назначает свободный порт на loopback. Упражнение не затрагивает окружение OpenStack.

Из корня проекта выполните команды в отдельном каталоге лабораторной работы.

```bash
cd labs/terraform-nginx
terraform init -lockfile=readonly
terraform validate
terraform test
terraform plan -out=lab.tfplan
terraform apply lab.tfplan
curl --noproxy '*' -fsS "$(terraform output -raw url)" | grep 'Welcome to nginx'
terraform plan -detailed-exitcode
terraform destroy
terraform state list
```

Перед применением и удалением сверьте план с именем контейнера. Повторный план должен завершиться с кодом 0. После удаления контейнера локальный образ nginx остаётся в кеше. При одновременных прогонах нужны разные каталоги состояния и разные значения `TF_VAR_name` с префиксом `pianoforma-nginx-lab-`.
