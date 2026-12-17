# Г.Р.У.Ш.А. · PEAR

Приватный self-hosted мессенджер для друзей и небольшой команды в эстетике советского ретрофутуризма: текст, фото, видео, аудио, слайды, роли с `@`-рассылкой и умный ввод дат.

> **Статус: этап 8 «Мини-приложения».** Реестр приложений, установка на уровне workspace с выданными scopes, изолированный sandbox-iframe без cookie и сети, SDK на `postMessage`, capability-вызовы от имени пользователя, ограниченное хранилище и три демо-приложения («Блокнот бригады», «Дежурный по связи», «Пульс каналов»). Этапы 0–7 — готовы: фундамент, auth/инвайты/RBAC, чаты и realtime, медиа, уведомления/push/даты, опросы/слайды/link previews, дизайн-система и PWA, админка и продакшн.

Полный план: [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md).

## Стек

| Слой           | Технологии                                                                       |
| -------------- | -------------------------------------------------------------------------------- |
| Web            | Next.js 16 (App Router, standalone), React 19, TypeScript strict, Tailwind CSS 4 |
| API            | tRPC 11, TanStack Query, Zod 4, superjson                                        |
| Auth           | Better Auth (username + password, Prisma adapter, сессии, инвайты)               |
| Данные         | PostgreSQL 17, Prisma 7 (`prisma-client` + `@prisma/adapter-pg`)                 |
| Realtime       | Socket.IO 4, Redis pub/sub, HMAC-токен рукопожатия                               |
| Медиа          | S3 presigned upload (MinIO), sharp, ffmpeg, file-type, music-metadata, blurhash  |
| Уведомления    | Web Push (VAPID), chrono-node, service worker                                    |
| Инфраструктура | Redis 8, MinIO (S3 API), Docker Compose                                          |
| Валидация      | Zod 4                                                                            |
| Качество       | ESLint 10, Prettier, Vitest, GitHub Actions                                      |
| PWA            | Serwist (Turbopack), IndexedDB outbox/кэш, Web App Manifest                      |

## Структура

```
pear/
├─ apps/
│  ├─ web/                 # Next.js: UI, /api/auth, /api/register, /api/trpc
│  │  └─ src/
│  │     ├─ app/           # setup, login, join/[code], workspace console, /~offline, manifest, /serwist/sw.js
│  │     ├─ components/    # вход/регистрация, консоль, чаты, медиа, приложения, ui-примитивы, palette, PWA
│  │     ├─ lib/           # authClient, tRPC, настройки, звук, offline-store (IndexedDB)
│  │     ├─ mini-apps/     # sandbox-документы, SDK и встроенные демо-приложения
│  │     └─ server/        # auth, tRPC-роутеры, DTO, Redis-события, аудит, push, maintenance
│  ├─ realtime/            # Socket.IO: auth, комнаты, presence, typing
│  └─ worker/              # тик maintenance: отложенные сообщения, напоминания, push
├─ packages/
│  ├─ config/              # общие tsconfig-пресеты
│  ├─ db/                  # Prisma schema, миграции, ленивый клиент
│  └─ shared/              # Zod-схемы, AST сообщений, права, env, realtime-контракты
├─ infra/
│  ├─ compose.dev.yml      # Postgres, Redis, MinIO
│  ├─ compose.yml          # production: Caddy, web, migrate, realtime, worker, backup
│  ├─ caddy/Caddyfile      # TLS и reverse proxy (web + /socket.io + media)
│  ├─ docker/              # Dockerfile'ы web, migrate, realtime/worker
│  └─ scripts/             # backup.sh, restore.sh
├─ docs/
│  ├─ ARCHITECTURE.md      # компоненты и потоки
│  ├─ API.md               # tRPC, REST, realtime, rate limits
│  ├─ RUNBOOK.md           # деплой, мониторинг, бэкапы, восстановление
│  ├─ SECURITY.md          # security review и остаточные риски
│  └─ adr/                 # архитектурные решения
└─ .github/workflows/ci.yml
```

## Требования

- **Node.js 22 LTS** (минимум 22.12; Prisma 7 официально поддерживает 20.19+, 22.12+, 24.x)
- **pnpm 12**
- **Docker Desktop / Docker Engine** с Compose v2

## Быстрый старт

```bash
pnpm install
cp .env.example .env        # Windows: Copy-Item .env.example .env
pnpm infra:up               # Postgres + Redis + MinIO
pnpm db:migrate             # применить начальную миграцию
pnpm dev                    # http://localhost:3000
pnpm dev:realtime           # http://localhost:3001 (во втором терминале)
pnpm dev:worker             # тик пушей/напоминаний (в третьем терминале)
```

Проверка узла: [`http://localhost:3000/api/health`](http://localhost:3000/api/health). Без запущенных Postgres/Redis/MinIO endpoint вернёт `503` и подробности по каждому компоненту. Health воркера — `http://localhost:3002/health`.

Чтобы включить Web Push, сгенерируйте ключи и пропишите их в `.env`:

```bash
pnpm --filter @pear/web exec web-push generate-vapid-keys
```

Без `MAINTENANCE_SECRET` воркер пропускает тики, а `/api/maintenance/run` отвечает `503`.

MinIO Console: [http://localhost:9001](http://localhost:9001) (`pear` / `pear-dev-secret`). Бакет `pear-media` создаётся автоматически сервисом `minio-init`.

Dev и CI используют образ `bitnamilegacy/minio:2025.7.23-debian-12-r5`: upstream убрал community-образ `minio/minio` и бинарные сборки. Причины и план перехода на поддерживаемый S3 — в [ADR 0005](./docs/adr/0005-minio-legacy-image.md).

### Полезные команды

| Команда                                      | Что делает                            |
| -------------------------------------------- | ------------------------------------- |
| `pnpm dev`                                   | Next.js dev-сервер                    |
| `pnpm dev:realtime`                          | Socket.IO-сервер realtime             |
| `pnpm dev:worker`                            | Воркер отложенных сообщений и push    |
| `pnpm build`                                 | `prisma generate` + production-сборка |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | Качество кода                         |
| `pnpm format` / `pnpm format:check`          | Prettier                              |
| `pnpm db:generate`                           | Сгенерировать Prisma Client           |
| `pnpm db:migrate`                            | `prisma migrate dev`                  |
| `pnpm db:migrate:deploy`                     | Применить миграции (CI/prod)          |
| `pnpm db:validate`                           | Проверить `schema.prisma`             |
| `pnpm db:studio`                             | Prisma Studio                         |
| `pnpm infra:up` / `pnpm infra:down`          | Поднять/остановить dev-инфраструктуру |
| `pnpm prod:up` / `pnpm prod:down`            | Production Compose с Caddy/TLS        |
| `pnpm prod:migrate`                          | One-shot миграции в production        |
| `pnpm backup:run`                            | Внеплановый backup БД и MinIO         |

## Переменные окружения

Корневой `.env` загружается и Next.js (`next.config.ts`), и Prisma CLI (`prisma.config.ts`). Шаблон — [`.env.example`](./.env.example); значения валидируются Zod в [`packages/shared/src/env.ts`](./packages/shared/src/env.ts).

| Переменная                                      | Назначение                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------- |
| `DATABASE_URL`                                  | PostgreSQL                                                                 |
| `BETTER_AUTH_SECRET`                            | Секрет Better Auth (>= 32 символов; в production должен быть уникальным)   |
| `BETTER_AUTH_URL`                               | Канонический URL auth; по умолчанию равен `APP_URL`                        |
| `REDIS_URL`                                     | Redis (pub/sub, presence)                                                  |
| `REALTIME_PORT`                                 | Порт Socket.IO-сервиса, по умолчанию `3001`                                |
| `NEXT_PUBLIC_REALTIME_URL`                      | URL realtime для браузера (`http://localhost:3001`)                        |
| `S3_ENDPOINT` / `S3_PUBLIC_URL`                 | MinIO endpoint; публичный URL должен совпадать с подписью presigned-ссылок |
| `S3_BUCKET` / `S3_ACCESS_KEY` / `S3_SECRET_KEY` | Доступ к S3                                                                |
| `MEDIA_MAX_IMAGE_MB` / `MEDIA_MAX_VIDEO_MB`     | Лимиты размера вложений (по умолчанию 20 / 250 МБ)                         |
| `MEDIA_MAX_AUDIO_MB` / `MEDIA_MAX_VOICE_MB`     | Лимиты аудио и голосовых (50 / 50 МБ)                                      |
| `MEDIA_MAX_FILE_MB`                             | Лимит произвольного файла (100 МБ)                                         |
| `MEDIA_PRESIGN_TTL_SECONDS`                     | Время жизни presigned-ссылки (900 секунд)                                  |
| `MEDIA_ORPHAN_TTL_HOURS`                        | Возраст сиротских вложений до удаления (24 часа)                           |
| `MEDIA_CLEANUP_SECRET`                          | Bearer-секрет для ночного `POST /api/media/cleanup` (опционально)          |
| `MAINTENANCE_SECRET`                            | Bearer-секрет для `POST /api/maintenance/run`; без него воркер выключен    |
| `WORKER_INTERVAL_SECONDS` / `WORKER_PORT`       | Период тика (10 с) и health-порт воркера (3002)                            |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`        | Ключи Web Push; без них push отключён                                      |
| `VAPID_SUBJECT`                                 | Контакт VAPID (`mailto:…`)                                                 |
| `APP_URL`                                       | Канонический URL приложения                                                |
| `NEXT_PUBLIC_APP_NAME` / `NEXT_PUBLIC_APP_URL`  | Публичные значения для клиента                                             |
| `LOG_LEVEL`                                     | Уровень логирования                                                        |

Секреты никогда не попадают в клиентский бандл: только переменные с префиксом `NEXT_PUBLIC_`.

## Модель данных

Схема уже покрывает весь домен, чтобы этапы 1–5 не переписывали фундамент:

- **Auth и доступ:** `User` (Better Auth + `username`), `Session`, `Account`, `Verification`, `Invite`, `Workspace`, `Membership`, `Role`, `MemberRole`.
- **Чаты:** единый `Chat` (`DM | GROUP | CHANNEL`), `ChatMember`, `ChannelOverride` (allow/deny по ролям), `dmKey` для уникальности личных диалогов.
- **Сообщения:** `Message` с rich `contentJson`, `contentText` для FTS, `clientId` для идемпотентности, `scheduledFor`; `Attachment`, `Reaction`, `Mention`, `ReadState`, `Notification`, `PushSubscription`, `Reminder`.
- **Контент:** `Poll`/`PollOption`/`PollVote`, `SlideDeck`/`Slide`, `LinkPreview`, `AuditLog`.

Особенности начальной миграции [`20261212000000_init`](./packages/db/prisma/migrations/20261212000000_init/migration.sql):

- GIN-индекс `to_tsvector('russian', "contentText")` для полнотекстового поиска;
- CHECK-ограничение на цель упоминания (`USER`, `ROLE`, `EVERYONE`/`HERE` — взаимоисключающие);
- UUIDv7 для прикладных сущностей, UTC для всех моментов времени.

## Аутентификация и доступ

- **Первый запуск:** откройте `/setup` — первая учётная запись создаёт рабочее пространство и становится его владельцем.
- **Дальше — только инвайты:** владелец или участник с правом `create_invites` создаёт ссылку `/join/<code>` в разделе «Инвайты».
- **Вход:** `/login`, по имени пользователя и паролю (email опционален; без email создаётся технический адрес).
- **Права:** 13 permissions, иерархия ролей по `position`; владелец неприкосновенен, не-владельцу нельзя выдавать роль выше своей.
- **Аудит:** создание/отзыв инвайтов, изменение ролей, исключение участника, смена workspace и отзыв сессий.
- **Сессии:** список активных устройств и отзыв любой сессии; забаненный аккаунт не получает новых сессий.

Прямой вызов Better Auth `/api/auth/sign-up/email` без заголовка `x-pear-invite-code` отклоняется database hook-ом. Подробнее — [ADR 0006](./docs/adr/0006-invite-only-registration.md).

## Сообщения и realtime

- **Чаты:** личные (уникальный `dmKey`), группы и каналы. Публичные каналы видны всем, отправка — после вступления; создание каналов требует `manage_channels`.
- **Отправка:** `messages.send` принимает AST, `clientId` и `replyToId`. Уникальность `(authorId, clientId)` делает повторную отправку безопасной, а UI показывает оптимистичное сообщение до ответа сервера.
- **Реакции, закрепление, редактирование и мягкое удаление** проверяются на сервере: автор или `manage_messages`, закрепление — `pin_messages`.
- **Прочитанность:** `ReadState.unreadCount` обновляется в транзакции; `chats.markRead` фиксирует `lastReadMessageId` и публикует `chat:read`. Непрочитанные счётчики видны в списке чатов.
- **Realtime:** web публикует события в Redis-канал `pear:events`, `apps/realtime` раздаёт их в комнаты через Socket.IO. Браузер получает короткоживущий HMAC-токен через `realtime.token`. Presence и typing эфемерны и в БД не пишутся.
- **Поиск:** `messages.search` использует GIN-индекс `to_tsvector('russian', contentText)` и учитывает доступные пользователю чаты.

Контракты AST, событий и токена лежат в `packages/shared`; подробности — в [ADR 0007](./docs/adr/0007-message-core-and-realtime.md).

## Медиа

- **Загрузка:** `media.createUpload` выдаёт presigned `PUT` в MinIO, браузер грузит файл напрямую с индикатором прогресса, затем `media.completeUpload` валидирует объект по magic bytes и размерам.
- **Изображения** нормализуются в WebP (полный размер до 2560 px, thumb до 480 px) и получают blurhash-заглушку; **видео** сохраняется как есть, из него извлекается постер; **аудио и голосовые** получают длительность и waveform; **файлы** скачиваются с `Content-Disposition: attachment`.
- **Доставка:** защищённый `/api/media/[attachmentId]` с проверкой сессии и доступа к чату, вариантами `thumb`/`waveform`, `download=1` и поддержкой HTTP `Range`.
- **Сообщения:** `messages.send` принимает до 10 `attachmentIds`; текст может быть пустым, если есть вложения. Только `READY`-вложения попадают в DTO и превью чата.
- **Лимиты:** фото 20 МБ, видео 250 МБ, аудио 50 МБ, голос 50 МБ, файл 100 МБ — настраиваются через `MEDIA_MAX_*_MB`.
- **Очистка сирот:** `media.cleanupOrphans` (право `manage_workspace`) или `POST /api/media/cleanup` с `Authorization: Bearer $MEDIA_CLEANUP_SECRET` для cron. Удаляются `PENDING`/`FAILED` и не привязанные к сообщению вложения старше `MEDIA_ORPHAN_TTL_HOURS`.

В dev MinIO разрешает CORS для `http://localhost:3000` и `http://127.0.0.1:3000` (`MINIO_API_CORS_ALLOW_ORIGIN`), иначе браузерный `PUT` не пройдёт. Подробности — в [ADR 0008](./docs/adr/0008-media-pipeline.md).

## Уведомления, push и даты

- **Упоминания:** `@user`, `@role`, `@everyone` и `@here` валидируются на сервере. Fan-out создаёт по одному уведомлению на получателя (сильнейший тип побеждает), исключает автора, учитывает mute чата и аккаунтный уровень. `@here` доставляется только онлайн-участникам из Redis presence.
- **Центр уведомлений:** раздел «Уведомления» с фильтрами «Все / Непрочитанные / Мои упоминания», счётчик в навигации и переход в чат по клику. Прочтение чата гасит его уведомления.
- **Mute и DND:** уровень уведомлений выбирается в шапке чата (`Все` / `Упоминания` / `Без звука`), тихие часы — в настройках оповещений. Диапазон `22:00–08:00` корректно переходит через полночь в IANA-зоне пользователя.
- **Web Push:** кнопка «Включить push» регистрирует `/sw.js` и подписку; сервер хранит endpoint в `PushSubscription`. Maintenance-тик отправляет push только для непрочитанных уведомлений, не в тихие часы и не пользователям с открытым приложением; протухшие подписки (404/410) удаляются.
- **Даты:** composer распознаёт «завтра в 18:00», «12 декабря», «через 2 часа» и пресеты `+30m`/`+2h`/`+3d`/`+1w`, показывает чип с моментом в вашей зоне и кнопки «Отложить»/«Напомнить». Тот же парсер используется для напоминаний из контекстного меню сообщения.
- **Отложенная отправка:** отложенное сообщение видно только автору (чип «отложено»), его можно переназначить или отменить; воркер атомарно отправляет его в срок и запускает обычный fan-out. Поиск, реакции и закрепление отложенных сообщений недоступны.
- **Worker:** `apps/worker` раз в `WORKER_INTERVAL_SECONDS` вызывает защищённый `POST /api/maintenance/run`; тот отправляет созревшие сообщения, напоминания и push. Без BullMQ: задержка — до одного интервала, зато нет нового брокера.

Детали — в [ADR 0009](./docs/adr/0009-notifications-push-scheduling.md).

## Опросы, слайды и link previews

- **Опросы:** переключатель «Опрос» в composer, 2–10 вариантов и режим нескольких ответов. Голос заменяется целиком (single-choice — один вариант, multi — набор), результаты и проценты обновляются у всех участников через событие `poll:updated`. Завершить опрос может автор или `manage_messages`; закрытие по `closesAt` вычисляется на клиенте и сервере.
- **Слайды:** режим «Слайды» превращает готовые изображения в упорядоченную колоду (`Message.type = SLIDES`). Каждый слайд — обычное вложение, поэтому защищённый `/api/media` работает без новых маршрутов. Полноэкранный viewer листает стрелками, Home/End/Escape, свайпами и показывает прогресс.
- **Закреплённое:** `chats.get` отдаёт до 20 закреплённых сообщений с автором и типом; панель в шапке чата раскрывается, показывает превью и позволяет открепить при праве `pin_messages`.
- **Link previews:** сервер извлекает первый http(s)-URL, кэширует OG-данные (`LinkPreview`, TTL 7 дней) и обогащает сообщение после того, как воркер загрузит страницу. Запросы защищены от SSRF: только публичные адреса, повторная проверка DNS и редиректов, таймауты и лимиты размера. Картинка перезаливается в MinIO и отдаётся через `/api/link-previews/[previewId]/image` только авторизованным; браузер не обращается к внешним хостам.

Детали — в [ADR 0010](./docs/adr/0010-slides-polls-link-previews.md).

## Админка и продакшн

- **Участники:** раздел «Участники» показывает роли, часовой пояс, время последней активности, статус бана и причину. Владелец неприкосновенен; нельзя модерировать участника с равной или высшей ролью.
- **Баны:** `members.ban` требует `ban_members`, удаляет все сессии пользователя, пишет аудит `member.banned` и через realtime-событие `member:banned` принудительно отключает активные сокеты. `members.unban` снимает бан.
- **Каналы:** `admin.channels` и раздел «Каналы» позволяют менять параметры групп/каналов, архивировать/восстанавливать их и задавать `ChannelOverride` (allow/deny по ролям). Deny всегда приоритетнее allow, владелец workspace не ограничивается. Права применяются в отправке, вложениях, упоминаниях, закреплении и модерации.
- **Статистика:** `admin.stats` и раздел «Админка» показывают участников, баны, роли, чаты по типам, сообщения, вложения по статусам и размерам, активные сессии, link previews и размер БД.
- **Rate limit:** Redis-счётчики с фиксированным окном для регистрации, отправки, поиска, загрузок и открытия DM; slowmode канала сохраняется. При недоступности Redis лимитер работает fail-open, чтобы не блокировать чат.
- **Развёртывание:** `infra/compose.yml` + `infra/caddy/Caddyfile` поднимают Caddy с автоматическим TLS, web (standalone, non-root), one-shot migrate, realtime, worker, PostgreSQL, Redis, MinIO, minio-init и backup. Скопируйте `.env.production.example` в `.env.production` и выполните `pnpm prod:up`.
- **Бэкапы:** `infra/scripts/backup.sh` делает `pg_dump -Fc` и архив MinIO с retention; `restore.sh` требует `CONFIRM=restore`. Пошаговые инструкции, мониторинг, тестовое восстановление и нагрузочный скрипт — в [RUNBOOK.md](./docs/RUNBOOK.md).
- **Безопасность:** CSP/HSTS/security-заголовки в приложении и Caddy, проверка загрузок, SSRF-защита link previews, аудит действий. Итоги review — в [SECURITY.md](./docs/SECURITY.md).

## CI

`.github/workflows/ci.yml` запускает на каждый push/PR:

1. `pnpm install --frozen-lockfile`
2. `format:check` → `lint` → `db:validate`
3. `db:migrate:deploy` против PostgreSQL-сервиса (проверяет SQL миграции)
4. `typecheck` → `test` → `build`
5. Smoke-тест `/api/health` против Postgres, Redis и MinIO.

## Документация

- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — компоненты, потоки запросов, данные и развёртывание.
- [`docs/API.md`](./docs/API.md) — tRPC-процедуры, REST-маршруты, realtime-события и rate limits.
- [`docs/RUNBOOK.md`](./docs/RUNBOOK.md) — продакшн-деплой, обновления, мониторинг, бэкапы/восстановление, инциденты и нагрузка.
- [`docs/SECURITY.md`](./docs/SECURITY.md) — матрица контролей, усиления этапов 7–8 и остаточные риски.
- [`docs/adr`](./docs/adr) — принятые архитектурные решения (включая [ADR 0013](./docs/adr/0013-mini-apps-sandbox.md) о sandbox-приложениях).
- [`AGENTS.md`](./AGENTS.md) — краткая карта проекта для ИИ-агентов.

## Дорожная карта

Этапы 0–8 завершены: MVP-1 и опциональный этап мини-приложений готовы. Сторонние приложения (загрузка манифестов и архивов) остаются за рамками: реестр и протокол это допускают, см. [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md).
