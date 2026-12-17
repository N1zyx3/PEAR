# Architecture Decision Records

Короткие записи о решениях, которые дорого менять позже. Формат: контекст → решение → последствия.

| ADR                                             | Решение                                      |
| ----------------------------------------------- | -------------------------------------------- |
| [0001](./0001-separate-realtime-service.md)     | Realtime — отдельный Socket.IO-сервис        |
| [0002](./0002-better-auth.md)                   | Better Auth вместо самописных сессий         |
| [0003](./0003-unified-chat-model.md)            | Единая модель `Chat` для DM, групп и каналов |
| [0004](./0004-utc-dates.md)                     | В БД только UTC, таймзоны — IANA             |
| [0005](./0005-minio-legacy-image.md)            | MinIO из Bitnami Legacy для dev и CI         |
| [0006](./0006-invite-only-registration.md)      | Регистрация только по инвайтам через хуки    |
| [0007](./0007-message-core-and-realtime.md)     | AST сообщений, идемпотентность и realtime    |
| [0008](./0008-media-pipeline.md)                | Presigned upload и обработка медиа           |
| [0009](./0009-notifications-push-scheduling.md) | Уведомления, push, отложенная отправка       |
| [0010](./0010-slides-polls-link-previews.md)    | Опросы, слайды, закреплённое и link previews |
| [0011](./0011-design-system-and-pwa.md)         | Дизайн-система, адаптив и PWA                |
| [0012](./0012-admin-and-production.md)          | Админка, баны, каналы и продакшн             |
| [0013](./0013-mini-apps-sandbox.md)             | Мини-приложения в sandbox-iframe и scopes    |
