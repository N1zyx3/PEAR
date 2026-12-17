# API PEAR

## Общие соглашения

- **tRPC:** базовый путь `/api/trpc`, батчинг через `?batch=1`, трансформер `superjson`.
- **Аутентификация:** cookie-сессия Better Auth. Все процедуры, кроме явно публичных (health, auth, register, login/join-страницы), требуют активную сессию и membership workspace; забаненный пользователь получает `UNAUTHORIZED`.
- **Валидация:** все входы описаны Zod-схемами в `packages/shared/src/*`; ошибки валидации возвращаются как `BAD_REQUEST` с `zodError`.
- **Коды ошибок tRPC:** `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `BAD_REQUEST`, `CONFLICT`, `TOO_MANY_REQUESTS`, `PRECONDITION_FAILED`.
- **Права:** `permissionProcedure(permission)` проверяет workspace-право; канальные действия дополнительно учитывают `ChannelOverride` (deny приоритетнее allow).

## tRPC-роутеры

### `admin`

Требуют соответствующих прав; мутации пишут `AuditLog`.

| Процедура                     | Право              | Назначение                                                                                       |
| ----------------------------- | ------------------ | ------------------------------------------------------------------------------------------------ |
| `admin.stats`                 | `manage_workspace` | Сводка: участники, баны, роли, чаты по типам, сообщения, вложения по статусам, сессии, размер БД |
| `admin.channels`              | `manage_channels`  | Список групп/каналов с количеством участников, сообщений и overrides                             |
| `admin.setChannelOverride`    | `manage_channels`  | Создать/обновить allow/deny для роли в канале (`chatId`, `roleId`, `allow`, `deny`)              |
| `admin.removeChannelOverride` | `manage_channels`  | Удалить override роли в канале                                                                   |
| `admin.setChannelArchived`    | `manage_channels`  | Архивировать/восстановить канал или группу                                                       |

### `apps`

Мини-приложения работают в sandbox-iframe; см. [ADR 0013](./adr/0013-mini-apps-sandbox.md).

| Процедура         | Право          | Назначение                                                                                     |
| ----------------- | -------------- | ---------------------------------------------------------------------------------------------- |
| `apps.list`       | сессия         | Установленные приложения и остаток встроенного каталога; `canManage` — подсказка для UI        |
| `apps.install`    | `manage_apps`  | Установить приложение (`slug`, `scopes`): scopes проверяются по манифесту, пишется аудит       |
| `apps.uninstall`  | `manage_apps`  | Удалить приложение вместе с его хранилищем                                                     |
| `apps.setEnabled` | `manage_apps`  | Включить/выключить приложение для workspace                                                    |
| `apps.launch`     | сессия         | HTML-документ для `iframe.srcdoc` и выданные scopes; недоступен, если приложение отключено     |
| `apps.invoke`     | сессия + scope | Один вызов SDK (`workspace.get`, `members.list`, `chats.list`, `messages.recent`, `storage.*`) |

`apps.invoke` исполняется от имени пользователя: личные диалоги, приватные каналы без членства, отложенные и удалённые сообщения недоступны. Хранилище приложения — 100 ключей, 16 КБ на значение, 64 КБ суммарно. Мутации установки пишут `mini_app.installed`, `mini_app.updated`, `mini_app.uninstalled` в аудит.

### `members`

| Процедура          | Право          | Назначение                                                             |
| ------------------ | -------------- | ---------------------------------------------------------------------- |
| `members.list`     | сессия         | Участники workspace с ролями, профилем, `bannedAt`/`banReason`         |
| `members.setRoles` | `manage_roles` | Назначить роли участнику (не выше своей позиции, владельца не трогать) |
| `members.ban`      | `ban_members`  | Забанить участника (`membershipId`, `reason?`), отозвать все сессии    |
| `members.unban`    | `ban_members`  | Снять бан и очистить причину                                           |

Бан публикует realtime-событие `member:banned` и разрывает сокеты пользователя. Цель не может быть владельцем или иметь позицию не ниже актора.

### `workspace`, `roles`, `invites`, `audit`

- `workspace.overview` — сводка текущего workspace и прав; `workspace.update` (`manage_workspace`); `workspace.removeMember` (`kick_members`).
- `roles.list` — роли; `roles.create/update/delete` (`manage_roles`); встроенная роль владельца защищена.
- `invites.list/create/revoke` (`create_invites`) — ссылки `/join/<code>`.
- `audit.list` (`view_audit_log`) — журнал действий с курсором и фильтром по `action`. Новые действия этапа 7: `member.banned`, `member.unbanned`, `channel.override_updated`, `channel.override_deleted`, `channel.archived`, `channel.restored`.

### `chats`

- `chats.list`, `chats.get` — доступные чаты и детали (закреплённые, участники, права UI с учётом overrides).
- `chats.create` — DM/группа/канал; канал требует `manage_channels`, группа — `send_messages`.
- `chats.openDm` — открыть/создать личный диалог.
- `chats.update` — изменить название/тему/slowmode; `chats.addMember`/`removeMember` — состав группы; `chats.join`/`leave` — вход в публичный канал/выход; `chats.markRead`, `chats.setNotificationLevel`.

### `messages`, `polls`

- `messages.list` — курсорная пагинация; `messages.send` — отправка/планирование (`clientId` для идемпотентности); `messages.edit`, `messages.delete`, `messages.pin`, `messages.react`, `messages.reschedule`, `messages.cancelScheduled`; `messages.search` — FTS-поиск с фильтрами.
- `polls.vote`, `polls.close` — голосование (замена голоса) и закрытие опроса.

### `media`

- `media.createUpload` — presigned `PUT` в MinIO (проверяет `attach_files` и лимиты); `media.completeUpload` — валидация и обработка; `media.cancelUpload`; `media.downloadUrl`; `media.cleanupOrphans` (`manage_workspace`).

### Прочие

- `notifications.list/unreadCount/markRead/markAllRead/settings/updateSettings/subscribePush/unsubscribePush/testPush`.
- `reminders.create/list/cancel`.
- `profile.update`, `profile.sessions`, `profile.revokeSession`.
- `realtime.token` — HMAC-токен для Socket.IO-рукопожатия (TTL 120 с).

## REST-маршруты

| Метод/путь                                    | Доступ                        | Назначение                                                                 |
| --------------------------------------------- | ----------------------------- | -------------------------------------------------------------------------- |
| `GET/POST /api/auth/[...all]`                 | публично                      | Better Auth (вход, выход, сессии, регистрация по инвайту)                  |
| `POST /api/register`                          | публично, rate limit 10/мин   | Регистрация с инвайтом (`x-pear-invite-code`)                              |
| `POST/GET /api/trpc/[trpc]`                   | по процедуре                  | tRPC                                                                       |
| `GET /api/health`                             | публично                      | `200` при `status: "ok"`, `503` при деградации; проверяет БД, Redis, MinIO |
| `POST /api/media/cleanup`                     | Bearer `MEDIA_CLEANUP_SECRET` | Очистка сиротских вложений для cron                                        |
| `POST /api/maintenance/run`                   | Bearer `MAINTENANCE_SECRET`   | Отложенные сообщения, напоминания, link previews, push                     |
| `GET /api/media/[attachmentId]`               | сессия + доступ к чату        | Выдача вложения (Range, `variant=thumb/waveform`, `download=1`)            |
| `GET /api/link-previews/[previewId]/image`    | сессия + доступ к чату        | Картинка link preview из MinIO                                             |
| `GET /manifest.webmanifest`, `/serwist/sw.js` | публично                      | PWA-манифест и service worker                                              |

## Rate limits

| Граница                  | Ключ               | Лимит         |
| ------------------------ | ------------------ | ------------- |
| `POST /api/register`     | IP                 | 10 / 60 с     |
| `messages.send`          | `userId`           | 30 / 10 с     |
| `messages.search`        | `userId`           | 60 / 60 с     |
| `media.createUpload`     | `userId`           | 60 / 60 с     |
| `chats.openDm`           | `userId`           | 30 / 60 с     |
| `apps.invoke`            | `userId`           | 120 / 60 с    |
| Better Auth (вход и др.) | встроенный limiter | по настройкам |

Slowmode канала проверяется отдельно в `messages.send`. Rate limit хранится в Redis (`pear:rl:*`); при недоступности Redis запросы пропускаются (fail-open).

## Realtime (Socket.IO)

- URL: `NEXT_PUBLIC_REALTIME_URL`, path `/socket.io`, WebSocket.
- Рукопожатие: `auth: { token }`, где токен получен из `realtime.token`; токен подписан HMAC (`BETTER_AUTH_SECRET`), содержит `userId`, `membershipId`, `workspaceId`, `exp`.
- Комнаты: `user:<id>`, `chat:<id>`, `workspace:<id>`.
- Серверные события: `message:new`, `message:updated`, `message:deleted`, `message:reaction`, `chat:updated`, `chat:read`, `poll:updated`, `link-preview:updated`, `notification:new`, `notification:read`, `reminder:fired`, `member:banned`, `presence:update`, `typing`.
- Клиентские сигналы: `chat:subscribe` (`{ chatId }`), `typing` (`{ chatId, isTyping }`).
- При получении `member:banned` realtime отключает все сокеты пользователя; клиент перенаправляется на `/login`.
