# Архитектура PEAR

## Обзор

PEAR — self-hosted мессенджер в монорепозитории pnpm. Один экземпляр обслуживает одно рабочее пространство (workspace), но модель данных готова к нескольким membership на пользователя.

```
Браузер / PWA
  │  HTTPS (Next.js UI, tRPC, REST)
  ▼
Caddy (TLS, маршрутизация, лимит тела запроса)
  ├─ web:3000        Next.js 16 standalone + /api/trpc + REST + медиа-роуты
  ├─ realtime:3001   Socket.IO (WebSocket /socket.io)
  ├─ worker:3002     планировщик maintenance
  └─ media.<domain>  MinIO/S3 (presigned upload/download, публичный S3 API)
        │
        ├─ PostgreSQL 17 (Prisma 7, источник истины)
        ├─ Redis 8 (pub/sub `pear:events`, presence, rate limit)
        └─ MinIO (медиа-объекты)
```

В dev-режиме сервисы запускаются по отдельности (`pnpm dev`, `pnpm dev:realtime`, `pnpm dev:worker`), инфраструктура — `infra/compose.dev.yml`. В продакшне всё описано в `infra/compose.yml`.

## Компоненты

| Компонент       | Где                                             | Ответственность                                                                                                                           |
| --------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Web UI и API    | `apps/web/src/app`, `apps/web/src/server`       | Экраны `/setup`, `/login`, `/join/[code]`, консоль workspace, PWA-оболочка; tRPC-роутеры, REST-маршруты, обработка медиа, auth            |
| Realtime        | `apps/realtime/src/index.ts`                    | Socket.IO-сервер: проверка HMAC-токена, комнаты пользователей/чатов/workspace, presence, typing, доставка Redis-событий, отключение банов |
| Worker          | `apps/worker/src/index.ts`                      | Раз в `WORKER_INTERVAL_SECONDS` вызывает `POST /api/maintenance/run`: отложенные сообщения, напоминания, link previews, Web Push          |
| База данных     | `packages/db`                                   | Prisma-схема, миграции, ленивый singleton-клиент, `pingDatabase()`                                                                        |
| Общие контракты | `packages/shared`                               | Zod-схемы границ, env, permission engine, AST сообщений, события realtime, формулы упоминаний/дат, правила админки и каналов              |
| Мини-приложения | `apps/web/src/mini-apps`, `server/mini-apps.ts` | Встроенный каталог, sandbox-документы и SDK; установка, scopes, capability-вызовы через хост                                              |
| Инфраструктура  | `infra/`                                        | Dev/prod Compose, Dockerfile'ы, Caddyfile, скрипты backup/restore                                                                         |

## Потоки запросов

### Аутентификация и доступ

- Better Auth (`apps/web/src/server/auth.ts`) хранит сессии в httpOnly/Secure/SameSite cookie, поддерживает username + пароль и rate limit. Database hooks (`auth-hooks.ts`) создают первый workspace с владельцем, обрабатывают инвайты и компенсируют неудачную регистрацию.
- Прямая регистрация через Better Auth разрешена только с валидным приглашением (`x-pear-invite-code`). `POST /api/register` дополнительно ограничен Redis-лимитом по IP.
- Каждый tRPC-запрос строит контекст (`server/trpc/context.ts`): сессия, membership с ролями, actor (`isOwner`, роли). Забаненный пользователь получает `session = null`; `protectedProcedure` требует сессию и membership, `permissionProcedure(permission)` проверяет workspace-право.
- Права объединяются по ролям (`collectPermissions`), иерархия задаётся `position`. Не-владелец не может выдавать роли выше своей или модерировать равного/высшего; владелец неприкосновенен.
- Для действий в конкретном канале используется `channelPermissions(actor, roleIds, chat)` (`server/chat-access.ts`): поверх workspace-прав применяются `ChannelOverride.allow` и `ChannelOverride.deny`, deny всегда побеждает. Владелец workspace игнорирует overrides.

### Сообщения и realtime

1. Клиент вызывает `messages.send` с AST-контентом, `clientId` и при необходимости вложениями. Сервер проверяет доступ к чату, права канала, rate limit, slowmode, архив, вложения и упоминания, затем в транзакции создаёт `Message` и связанные `Mention`/вложения.
2. Уникальность `(authorId, clientId)` обеспечивает идемпотентность повторной отправки. Для отложенных сообщений (`scheduledFor`) запись видна только автору до отправки.
3. После транзакции web публикует событие в Redis-канал `pear:events` (`server/events.ts`). `apps/realtime` читает канал и рассылает события в Socket.IO-комнаты `user:<id>`, `chat:<id>`, `workspace:<id>`.
4. Браузер получает короткоживущий (120 с) HMAC-токен через `realtime.token` и проходит рукопожатие Socket.IO. Клиентский `RealtimeProvider` подписывается на комнаты чатов и реагирует на `member:banned`.
5. Упоминания и ответы создают `Notification`; `@here` учитывает online-пользователей из Redis presence. Push отправляет worker через maintenance-тик.

### Медиа

1. `media.createUpload` проверяет права (`attach_files` с учётом канала), выдаёт presigned `PUT` в MinIO и создаёт `Attachment` в статусе `PENDING`.
2. Браузер загружает файл напрямую в MinIO. `media.completeUpload` проверяет объект (размер, magic bytes, MIME), для изображений делает WebP/thumb/blurhash, для видео — постер, для аудио — waveform, и переводит вложение в `READY`.
3. Выдача идёт только через защищённый `/api/media/[attachmentId]` (проверка сессии и доступа к чату, поддержка `Range`, `download=1` с `Content-Disposition`). Прямые ссылки на MinIO не публикуются наружу.
4. Сироты чистятся `media.cleanupOrphans` или cron-маршрутом `/api/media/cleanup` с Bearer-секретом.

### Отложенные задачи и maintenance

- `apps/worker` — лёгкий процесс без брокера очередей: он периодически вызывает защищённый `POST /api/maintenance/run` с `Authorization: Bearer $MAINTENANCE_SECRET`.
- Маршрут отправляет созревшие сообщения, напоминания, обрабатывает очередь link previews (с SSRF-защитой) и рассылает Web Push. Без `MAINTENANCE_SECRET` тик пропускается.

### Администрирование

- `admin.stats` — сводка по workspace и размеру БД.
- `admin.channels` и мутации overrides/архива — управление каналами и правами ролей; операции пишутся в `AuditLog` в той же транзакции и публикуют `chat:updated` участникам.
- `members.ban/unban` — бан с отзывом сессий, аудит и realtime-событие `member:banned`, которое разрывает активные сокеты пользователя.
- UI: разделы «Участники», «Роли», «Инвайты», «Аудит», «Сессии», «Каналы», «Приложения», «Админка» в `workspace-console.tsx`.

### Мини-приложения

1. Реестр описан в `packages/shared/src/mini-apps.ts`; `apps.list` лениво создаёт строки `MiniApp`, установки живут в `MiniAppInstall` на workspace.
2. `apps.launch` возвращает готовый HTML. UI рендерит его в `iframe` с `sandbox="allow-scripts"` и `srcDoc`: у документа opaque origin, поэтому cookie, `localStorage` и DOM терминала недоступны.
3. SDK (`window.Pear`) общается с хостом через `postMessage` (`pear-mini-app/1`). Хост проверяет `event.source`, Zod-схему и выданные scopes, затем вызывает `apps.invoke`.
4. `apps.invoke` исполняется с сессией пользователя: DM и приватные каналы без членства скрыты, отложенные и удалённые сообщения не отдаются. Хранилище приложения ограничено 64 КБ и живёт в `MiniAppInstall.storage`.
5. Установка/удаление/включение требуют `manage_apps` и пишутся в аудит (`mini_app.*`).

## Данные

Ключевые сущности (`packages/db/prisma/schema.prisma`):

- Доступ: `User`, `Session`, `Account`, `Verification`, `Workspace`, `Membership`, `Role`, `MemberRole`, `Invite`, `AuditLog`.
- Чаты: `Chat` (`DM | GROUP | CHANNEL`, `isPrivate`, `archivedAt`, `slowmode`, `dmKey`), `ChatMember`, `ChannelOverride`.
- Сообщения: `Message` (AST `contentJson`, `contentText` для FTS, `clientId`, `scheduledFor`, `pinnedAt`, `deletedAt`), `Attachment`, `Reaction`, `Mention`, `ReadState`.
- Контент и уведомления: `Poll`/`PollOption`/`PollVote`, `SlideDeck`/`Slide`, `LinkPreview`, `Notification`, `PushSubscription`, `Reminder`.
- Приложения: `MiniApp` (каталог: slug, версия, scopes) и `MiniAppInstall` (scopes установки, `enabled`, JSON-хранилище).

Все моменты времени хранятся в UTC; пользовательские часовые пояса — IANA-строки. Поиск использует GIN-индекс по `to_tsvector('russian', "contentText")`. UUIDv7 генерируются приложением.

## Развёртывание и отказоустойчивость

- `infra/compose.yml` поднимает Caddy (TLS и маршрутизация), web (standalone, non-root), one-shot migrate, realtime, worker, PostgreSQL, Redis, MinIO, minio-init и backup.
- Health-точки: web — `/api/health` (PostgreSQL/Redis/MinIO, `503` при деградации), realtime — `:3001/health` (PostgreSQL + Redis), worker — `:3002/health`. Docker healthcheck'и управляют порядком запуска и перезапуском.
- Redis используется для pub/sub, presence и rate limit. При недоступности Redis rate limiter работает fail-open, а health показывает деградацию; события realtime в этот момент не доставляются до восстановления.
- Единственные узлы состояния — PostgreSQL и MinIO; их резервное копирование и восстановление описаны в [RUNBOOK.md](./RUNBOOK.md).
- Горизонтальное масштабирование realtime требует Redis adapter и sticky sessions; для MVP-1 достаточно одного экземпляра (см. `IMPLEMENTATION_PLAN.md`, раздел рисков).
