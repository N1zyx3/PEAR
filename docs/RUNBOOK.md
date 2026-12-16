# RUNBOOK: продакшн, мониторинг, бэкапы и нагрузка

## 1. Требования к хосту

- Linux VPS (ориентир из плана: 4 vCPU / 8 ГБ RAM / 150–250 ГБ SSD).
- Docker Engine + Compose v2.
- DNS A/AAAA записи для `DOMAIN` (приложение и `/socket.io`) и `MEDIA_DOMAIN` (MinIO/S3) указывают на хост.
- Открыты порты 80/443 (TCP и UDP для HTTP/3 у Caddy). PostgreSQL, Redis, MinIO и внутренние порты наружу не публикуются.

## 2. Первичное развёртывание

```bash
git clone <repo> pear && cd pear
cp .env.production.example .env.production
# Отредактируйте .env.production: DOMAIN, MEDIA_DOMAIN, пароли, BETTER_AUTH_SECRET,
# MAINTENANCE_SECRET, MEDIA_CLEANUP_SECRET, VAPID_*.
pnpm prod:up
```

`pnpm prod:up` соответствует:

```bash
docker compose -f infra/compose.yml --env-file .env.production up -d --build
```

Что происходит:

1. Поднимаются `postgres`, `redis`, `minio`; `minio-init` создаёт приватный бакет `pear-media`.
2. One-shot сервис `migrate` применяет миграции Prisma (`pnpm db:migrate:deploy`).
3. Стартуют `web` (`:3000`), `realtime` (`:3001`), `worker` (`:3002`) с healthcheck'ами.
4. `caddy` получает TLS-сертификаты и проксирует `DOMAIN` на web, `DOMAIN/socket.io/*` на realtime, `MEDIA_DOMAIN` на MinIO.
5. `backup` раз в `BACKUP_INTERVAL_SECONDS` (по умолчанию сутки) делает дамп БД и архив медиа.

Проверка:

```bash
curl -fsS https://$DOMAIN/api/health
docker compose -f infra/compose.yml --env-file .env.production ps
```

Откройте `https://$DOMAIN/setup` и создайте владельца. Дальше регистрация — только по инвайтам из раздела «Инвайты».

> `S3_PUBLIC_URL` в compose равен `https://${MEDIA_DOMAIN}` и должен совпадать с адресом, по которому браузер реально обращается к MinIO: иначе подпись presigned URL не сойдётся. `S3_ENDPOINT=http://minio:9000` используется сервером внутри сети Compose.

## 3. Обновление

```bash
git pull
# Сделайте внеплановый бэкап (см. ниже)
pnpm prod:up              # пересоберёт образы; one-shot migrate применит миграции
curl -fsS https://$DOMAIN/api/health
```

Отдельный запуск миграций: `pnpm prod:migrate`. При коротком downtime допустим рестарт web/realtime/worker после миграции; отложенные сообщения и очередь восстановятся по БД.

Откат: вернитесь на предыдущий тег/коммит `git checkout <ref>`, затем `pnpm prod:up`. Если миграция несовместима с откатом кода, восстановите БД из дампа (раздел 5).

## 4. Мониторинг и логи

| Точка                            | Что проверяет                                             |
| -------------------------------- | --------------------------------------------------------- |
| `GET https://$DOMAIN/api/health` | PostgreSQL, Redis, MinIO; `200`/`ok` или `503`/`degraded` |
| `http://realtime:3001/health`    | PostgreSQL и Redis внутри сети Compose                    |
| `http://worker:3002/health`      | живость воркера                                           |
| `docker compose ... ps`          | статусы и healthcheck'и всех сервисов                     |

Рекомендации:

- Внешний аптайм-монитор (Uptime Kuma / healthchecks.io) на `https://$DOMAIN/api/health` с ожиданием JSON `status == "ok"`; алерт на `503` или таймаут.
- Сбор логов: `docker compose -f infra/compose.yml --env-file .env.production logs -f --tail=200 web realtime worker caddy backup`.
- Для централизованных логов направьте stdout контейнеров в journald/Vector/Loki; секреты в логи не пишутся.
- Метрики нагрузки смотрите через `docker stats` и `pg_stat_activity`; при росте медиа следите за свободным местом (`df -h` и `docker system df`).
- Ошибки приложения (pino/структурированный JSON) можно подключить отдельно; текущие процессы пишут в stdout с префиксами `[realtime]`, `[worker]`, `[backup]`.

## 5. Резервное копирование и восстановление

### Что сохраняется

- `pg_dump -Fc` базы `pear` → `/backups/db-<UTC>.dump` в volume `backups`.
- tar-архив данных MinIO (`minio-data`) → `/backups/minio-<UTC>.tar.gz`.
- Retention: файлы старше `BACKUP_RETENTION_DAYS` (14) удаляются. Для серии 7/30/90 настройте внешнее копирование.

### Внеплановый бэкап

```bash
pnpm backup:run
docker compose -f infra/compose.yml --env-file .env.production exec backup ls -lh /backups
```

Чтобы забрать бэкапы с хоста:

```bash
docker run --rm -v pear_backups:/backups -v "$PWD:/out" alpine \
  sh -c 'cp /backups/db-*.dump /backups/minio-*.tar.gz /out/'
```

Обязательно настройте offsite-копирование (restic/rclone/scp) с шифрованием: volume `backups` на том же диске не защищает от потери хоста. Пример cron на хосте:

```cron
17 3 * * * cd /opt/pear && docker run --rm -v pear_backups:/src:ro -v /mnt/offsite:/dst restic/restic backup /src
```

### Восстановление

1. Остановите приложение, чтобы никто не писал в БД и MinIO:

   ```bash
   docker compose -f infra/compose.yml --env-file .env.production stop web realtime worker caddy
   ```

2. Выберите дамп и (опционально) архив медиа в volume `backups`.
3. Выполните восстановление (скрипт требует `CONFIRM=restore`, пересоздаёт схему `public` и распаковывает медиа в `/minio-data`):

   ```bash
   docker compose -f infra/compose.yml --env-file .env.production run --rm --no-deps \
     --entrypoint /bin/sh -e CONFIRM=restore backup \
     /scripts/restore.sh /backups/db-<stamp>.dump /backups/minio-<stamp>.tar.gz
   ```

   Сервис `backup` уже смонтирован с volume `backups`, `postgres-data` и `minio-data`, поэтому скрипт видит дампы и пишет медиа в нужный volume.

4. Запустите стек и проверьте здоровье и вход:

   ```bash
   docker compose -f infra/compose.yml --env-file .env.production up -d
   curl -fsS https://$DOMAIN/api/health
   ```

5. Раз в квартал проводите **тестовое восстановление** на отдельном стенде/volume и фиксируйте результат. Проверьте, что после восстановления открываются старые вложения и поиск.

## 6. Типовые инциденты

| Симптом                                    | Действия                                                                                                                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/health` показывает `degraded`        | Смотрите `checks` в JSON: перезапустите соответствующий сервис (`docker compose ... restart postgres/redis/minio`), проверьте логи и диск                   |
| Realtime не подключается                   | Проверьте `caddy` и `realtime` health, совпадение `NEXT_PUBLIC_REALTIME_URL`/`BETTER_AUTH_URL` с `DOMAIN`, логи `[realtime]`                                |
| Push не приходит                           | Проверьте `VAPID_*`, `MAINTENANCE_SECRET`, логи `worker` и `web`; подписки с 404/410 удаляются автоматически                                                |
| Забаненный пользователь жалуется на доступ | Сессии удалены, сокеты разорваны; убедитесь, что `realtime` перезапущен с актуальным кодом и получает `member:banned`                                       |
| Мало места на диске                        | Уменьшите retention/архив, очистите старые образы (`docker image prune`), проверьте сиротские вложения через `/api/media/cleanup`                           |
| Нужно сменить секреты                      | Обновите `.env.production`, затем `docker compose ... up -d` (пересоздаст контейнеры); для `MAINTENANCE_SECRET`/`MEDIA_CLEANUP_SECRET` обновите cron/воркер |

## 7. Нагрузочная проверка

Скрипт `apps/web/scripts/realtime-load.mjs` поднимает N Socket.IO-клиентов и шлёт `typing` в выбранный чат. Цель MVP-1 — 100 одновременных сокетов и стабильность; для 50 сообщений/с дополнительно запускают генератор через `messages.send` (например, k6/Artillery по tRPC-эндпоинту с реальным cookie и `clientId`).

```bash
cd apps/web
SOCKETS=100 DURATION=1800 \
LOAD_USERNAME=loadtest LOAD_PASSWORD=... \
LOAD_CHAT_ID=<id> \
APP_URL=https://chat.example.com REALTIME_URL=https://chat.example.com \
node scripts/realtime-load.mjs
```

- Для длительного прогона (30 минут) используйте отдельного тестового пользователя и канал, чтобы не засорять аудит и уведомления.
- Альтернатива: `LOAD_TOKEN=<token>` (получить через `realtime.token`) или `LOAD_COOKIE`.
- Следите за `/api/health`, `docker stats`, задержкой Redis и количеством ошибок в логах realtime. При деградации проверьте CPU/память контейнеров и лимиты PostgreSQL.

## 8. Чек-лист безопасности перед выкладкой

- [ ] `.env.production` не закоммичен, права `600`; сгенерированы уникальные `BETTER_AUTH_SECRET`, `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD`, секреты maintenance/cleanup.
- [ ] Наружу открыты только 80/443; Postgres/Redis/MinIO недоступны из интернета.
- [ ] Включён HTTPS (Caddy), проверены заголовки HSTS/CSP (`curl -I https://$DOMAIN`).
- [ ] Настроено offsite-резервное копирование и проверено восстановление.
- [ ] Проверены `/api/health`, realtime `/health`, worker `/health`.
- [ ] Владелец создан через `/setup`, дальнейшая регистрация — только по инвайтам.
- [ ] Тестовые инвайты/роли/сессии убраны, аудит просмотрен.
