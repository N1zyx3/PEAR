# Г.Р.У.Ш.А. · PEAR

Приватный self-hosted мессенджер для друзей и небольшой команды в эстетике советского ретрофутуризма: текст, фото, видео, аудио, слайды, роли с `@`-рассылкой и умный ввод дат.

> **Статус: этап 3 «Медиа».** Presigned upload в MinIO/S3, изображения с WebP-превью и blurhash, видео с постером, аудио/голосовые с waveform и плеером, произвольные файлы, доставка через защищённый route с Range и очистка сиротских вложений. Этапы 1–2 — готовы: Better Auth, инвайты, роли, permission engine, аудит, чаты/сообщения, realtime, ответы, реакции и поиск.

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
| Инфраструктура | Redis 8, MinIO (S3 API), Docker Compose                                          |
| Валидация      | Zod 4                                                                            |
| Качество       | ESLint 10, Prettier, Vitest, GitHub Actions                                      |
| Будущее        | BullMQ, Serwist, Web Push                                                        |

## Структура

```
pear/
├─ apps/
│  ├─ web/                 # Next.js: UI, /api/auth, /api/register, /api/trpc
│  │  └─ src/
│  │     ├─ app/           # setup, login, join/[code], workspace console, /api/media
│  │     ├─ components/    # вход/регистрация, консоль, чаты, медиа, realtime-provider
│  │     ├─ lib/           # authClient и tRPC-клиент
│  │     └─ server/        # auth, tRPC-роутеры, DTO, Redis-события, аудит
│  └─ realtime/            # Socket.IO: auth, комнаты, presence, typing
├─ packages/
│  ├─ config/              # общие tsconfig-пресеты
│  ├─ db/                  # Prisma schema, миграции, ленивый клиент
│  └─ shared/              # Zod-схемы, AST сообщений, права, env, realtime-контракты
├─ infra/
│  └─ compose.dev.yml      # Postgres, Redis, MinIO
├─ docs/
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
```

Проверка узла: [`http://localhost:3000/api/health`](http://localhost:3000/api/health). Без запущенных Postgres/Redis/MinIO endpoint вернёт `503` и подробности по каждому компоненту.

MinIO Console: [http://localhost:9001](http://localhost:9001) (`pear` / `pear-dev-secret`). Бакет `pear-media` создаётся автоматически сервисом `minio-init`.

Dev и CI используют образ `bitnamilegacy/minio:2025.7.23-debian-12-r5`: upstream убрал community-образ `minio/minio` и бинарные сборки. Причины и план перехода на поддерживаемый S3 — в [ADR 0005](./docs/adr/0005-minio-legacy-image.md).

### Полезные команды

| Команда                                      | Что делает                            |
| -------------------------------------------- | ------------------------------------- |
| `pnpm dev`                                   | Next.js dev-сервер                    |
| `pnpm dev:realtime`                          | Socket.IO-сервер realtime             |
| `pnpm build`                                 | `prisma generate` + production-сборка |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | Качество кода                         |
| `pnpm format` / `pnpm format:check`          | Prettier                              |
| `pnpm db:generate`                           | Сгенерировать Prisma Client           |
| `pnpm db:migrate`                            | `prisma migrate dev`                  |
| `pnpm db:migrate:deploy`                     | Применить миграции (CI/prod)          |
| `pnpm db:validate`                           | Проверить `schema.prisma`             |
| `pnpm db:studio`                             | Prisma Studio                         |
| `pnpm infra:up` / `pnpm infra:down`          | Поднять/остановить dev-инфраструктуру |

## Переменные окружения

Корневой `.env` загружается и Next.js (`next.config.ts`), и Prisma CLI (`prisma.config.ts`). Шаблон — [`.env.example`](./.env.example); значения валидируются Zod в [`packages/shared/src/env.ts`](./packages/shared/src/env.ts).

| Переменная                                      | Назначение                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------- |
| `DATABASE_URL`                                  | PostgreSQL                                                                 |
| `BETTER_AUTH_SECRET`                            | Секрет Better Auth (>= 32 символов; в production должен быть уникальным)   |
| `BETTER_AUTH_URL`                               | Канонический URL auth; по умолчанию равен `APP_URL`                        |
| `REDIS_URL`                                     | Redis (pub/sub, presence, BullMQ)                                          |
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

## CI

`.github/workflows/ci.yml` запускает на каждый push/PR:

1. `pnpm install --frozen-lockfile`
2. `format:check` → `lint` → `db:validate`
3. `db:migrate:deploy` против PostgreSQL-сервиса (проверяет SQL миграции)
4. `typecheck` → `test` → `build`
5. Smoke-тест `/api/health` против Postgres, Redis и MinIO.

## Документация

- [`docs/adr`](./docs/adr) — принятые архитектурные решения:
  - отдельный realtime-сервис и протокол событий;
  - Better Auth;
  - единая модель `Chat`;
  - UTC + IANA-таймзоны;
  - AST сообщений и идемпотентная отправка;
  - presigned upload и обработка медиа.
- [`AGENTS.md`](./AGENTS.md) — краткая карта проекта для ИИ-агентов.

## Дорожная карта

Этапы 0, 1, 2 и 3 завершены. Следующий — **Упоминания, push и даты**: фан-аут `@role`/`@everyone`, центр уведомлений, Web Push, парсер дат, отложенная отправка и напоминания.
