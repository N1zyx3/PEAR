# Г.Р.У.Ш.А. · PEAR

Приватный self-hosted мессенджер для друзей и небольшой команды в эстетике советского ретрофутуризма: текст, фото, видео, аудио, слайды, роли с `@`-рассылкой и умный ввод дат.

> **Статус: этап 0 «Фундамент».** Работает каркас монорепозитория, Prisma-схема домена, dev-инфраструктура, healthcheck, линтеры и CI. Авторизация появится на этапе 1.

Полный план: [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md).

## Стек

| Слой           | Технологии                                                                       |
| -------------- | -------------------------------------------------------------------------------- |
| Web            | Next.js 16 (App Router, standalone), React 19, TypeScript strict, Tailwind CSS 4 |
| Данные         | PostgreSQL 17, Prisma 7 (`prisma-client` + `@prisma/adapter-pg`)                 |
| Инфраструктура | Redis 8, MinIO (S3 API), Docker Compose                                          |
| Валидация      | Zod 4                                                                            |
| Качество       | ESLint 10, Prettier, Vitest, GitHub Actions                                      |
| Будущее        | Socket.IO + Redis adapter, BullMQ, Better Auth, Serwist                          |

## Структура

```
pear/
├─ apps/
│  └─ web/                 # Next.js: UI, route handlers, будущий tRPC
├─ packages/
│  ├─ config/              # общие tsconfig-пресеты
│  ├─ db/                  # Prisma schema, миграции, ленивый клиент
│  └─ shared/              # Zod-схемы env, типы health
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
```

Проверка узла: [`http://localhost:3000/api/health`](http://localhost:3000/api/health). Без запущенных Postgres/Redis/MinIO endpoint вернёт `503` и подробности по каждому компоненту.

MinIO Console: [http://localhost:9001](http://localhost:9001) (`pear` / `pear-dev-secret`). Бакет `pear-media` создаётся автоматически сервисом `minio-init`.

Dev и CI используют образ `bitnamilegacy/minio:2025.7.23-debian-12-r5`: upstream убрал community-образ `minio/minio` и бинарные сборки. Причины и план перехода на поддерживаемый S3 — в [ADR 0005](./docs/adr/0005-minio-legacy-image.md).

### Полезные команды

| Команда                                      | Что делает                            |
| -------------------------------------------- | ------------------------------------- |
| `pnpm dev`                                   | Next.js dev-сервер                    |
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
| `REDIS_URL`                                     | Redis (pub/sub, presence, BullMQ)                                          |
| `S3_ENDPOINT` / `S3_PUBLIC_URL`                 | MinIO endpoint; публичный URL должен совпадать с подписью presigned-ссылок |
| `S3_BUCKET` / `S3_ACCESS_KEY` / `S3_SECRET_KEY` | Доступ к S3                                                                |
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

## CI

`.github/workflows/ci.yml` запускает на каждый push/PR:

1. `pnpm install --frozen-lockfile`
2. `format:check` → `lint` → `db:validate`
3. `db:migrate:deploy` против PostgreSQL-сервиса (проверяет SQL миграции)
4. `typecheck` → `test` → `build`
5. Smoke-тест `/api/health` против Postgres, Redis и MinIO.

## Документация

- [`docs/adr`](./docs/adr) — принятые архитектурные решения:
  - отдельный realtime-сервис;
  - Better Auth;
  - единая модель `Chat`;
  - UTC + IANA-таймзоны.
- [`AGENTS.md`](./AGENTS.md) — краткая карта проекта для ИИ-агентов.

## Дорожная карта

Этап 0 завершён. Следующий — **Auth + workspace**: Better Auth, вход по username и паролю, инвайты, первый пользователь = owner, профиль, роли и permission engine, аудит.
