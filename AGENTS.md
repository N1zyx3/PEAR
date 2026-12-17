# AGENTS.md

## Core Rules

- **Stack:** pnpm workspaces, Node.js >= 22, TypeScript strict, Next.js 16 (App Router, standalone), React 19, Prisma 7 + PostgreSQL, Redis, MinIO/S3, Tailwind CSS 4, Zod 4, Vitest.
- **Structure:** `apps/web` (UI + tRPC/REST), future `apps/realtime` / `apps/worker`; `packages/db` (Prisma), `packages/shared` (env, types, Zod), `packages/config` (tsconfig presets).
- **Commands:** `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format`; DB: `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:migrate:deploy`, `pnpm db:studio`; infra: `pnpm infra:up`, `pnpm infra:down`.
- **Conventions:** UTC in DB + IANA timezone per user; UUIDv7 for app entities; validate at every boundary with Zod; never render raw HTML; server is the source of truth for permissions and mentions; soft-delete users/messages.
- **Prisma:** schema lives in `packages/db/prisma/schema.prisma`; client is generated to `packages/db/src/generated/prisma` (gitignored); run `pnpm db:generate` after schema changes. Custom SQL (FTS GIN, CHECK constraints) is appended to migrations.
- **Env:** root `.env` (see `.env.example`), validated in `packages/shared/src/env.ts`; never commit secrets; only `NEXT_PUBLIC_*` may reach the client.

## Project Navigation

- `apps/web/src/app` — маршруты: `/setup`, `/login`, `/join/[code]`, workspace console, `/~offline`, `/api/auth`, `/api/register`, `/api/trpc`, `/manifest.webmanifest`, `/serwist/sw.js`.
- `apps/web/src/server/auth.ts` — Better Auth: Prisma adapter, username plugin, rate limit, database hooks.
- `apps/web/src/server/auth-hooks.ts` — bootstrap workspace, инвайты, компенсация неудачной регистрации, бан сессий.
- `apps/web/src/server/trpc` — контекст, protected/permission procedures и роутеры `admin`, `workspace`, `members` (роли, ban/unban), `roles`, `invites`, `profile`, `audit`, `chats`, `messages`, `media`, `polls`, `notifications`, `reminders`, `realtime`.
- `apps/web/src/server/rate-limit.ts` — Redis fixed-window rate limit (fail-open); `server/chat-access.ts` — доступ и `channelPermissions` с учётом `ChannelOverride`; `server/audit.ts` — `AuditAction` и запись аудита.
- `apps/web/src/server/trpc/routers/chats.ts`, `messages.ts` — чаты, курсорная пагинация, FTS-поиск, реакции и прочитанность; DTO в `server/chat-dto.ts` и `server/message-dto.ts`.
- `apps/web/src/mini-apps` — sandbox-документы и SDK встроенных мини-приложений; `server/trpc/routers/apps.ts` — реестр, установка, scopes и `apps.invoke`; UI — `components/apps-panel.tsx`.
- `apps/web/src/server/media-storage.ts` — S3/MinIO presigned upload/download, потоки и удаление; `media-processing.ts` — magic bytes, sharp, ffmpeg, waveform, blurhash; `media-dto.ts`, `media-cleanup.ts`, `routers/media.ts`.
- `apps/web/src/app/api/media/[attachmentId]/route.ts` — защищённая выдача медиа с Range и вариантами `thumb`/`waveform`; `/api/media/cleanup` — cron-очистка по Bearer-секрету.
- `apps/web/src/server/events.ts` — публикация конвертов в Redis-канал `pear:events`.
- `apps/realtime/src/index.ts` — Socket.IO, HMAC-рукопожатие, комнаты, presence/typing.
- `apps/web/src/components/chat-console.tsx` — чат-интерфейс, optimistic UI, загрузка/запись вложений; `media-attachments.tsx` — картинки, видео, waveform-плеер, файлы; `rich-messages.tsx` — опросы, слайд-колоды с viewer и карточки link previews; `realtime-provider.tsx` — сокет-клиент.
- `apps/web/src/components/workspace-console.tsx`, `command-palette.tsx`, `search-panel.tsx`, `onboarding-dialog.tsx`, `member-card.tsx` — оболочка с боковым рельсом/нижней навигацией, `Ctrl/Cmd+K`, поиск, первый запуск, карточка участника, разделы «Каналы» (`channels-panel.tsx`) и «Админка» (`admin-panel.tsx`).
- `apps/web/next.config.ts` — standalone-сборка, CSP/security-заголовки; `apps/web/scripts/realtime-load.mjs` — Socket.IO нагрузочный скрипт.
- `infra/compose.yml`, `infra/caddy/Caddyfile`, `infra/docker/*`, `infra/scripts/backup.sh`, `restore.sh` — production-развёртывание, TLS, бэкапы; `.env.production.example` — шаблон прод-секретов.
- `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/RUNBOOK.md`, `docs/SECURITY.md` — архитектура, API, эксплуатация и security review.
- `apps/web/src/components/ui/primitives.tsx`, `globals.css` — дизайн-система и токены; `lib/preferences.ts`, `lib/sound.ts` — звук/анимации/сканлайны на устройстве.
- `apps/web/src/app/sw.ts`, `app/serwist/[path]/route.ts`, `manifest.ts`, `components/pwa-provider.tsx`, `outbox-provider.tsx`, `lib/offline-store.ts` — Serwist-воркер, push/клик по уведомлению, манифест, офлайн-кэш и очередь отправки.
- `packages/shared/src/messages.ts`, `realtime.ts`, `chats.ts` — AST сообщений, контракты событий, схемы чатов; `media.ts` — типы, лимиты, MIME и URL вложений; `polls.ts`, `slides.ts`, `link-previews.ts` — опросы, колоды и SSRF-проверки ссылок.
- `apps/web/src/server/trpc/routers/polls.ts` — голосование и закрытие опросов; `server/link-previews.ts` — OG-загрузка воркером и публикация `link-preview:updated`; `app/api/link-previews/[previewId]/image/route.ts` — защищённая выдача картинки превью.
- `packages/shared/src/permissions.ts` — список прав и permission engine (юнит-тесты рядом); `admin.ts` — баны, иерархия, `resolveChannelPermissions` и Zod-схемы админки.
- `packages/shared/src/identity.ts`, `workspace.ts` — Zod-схемы границ.
- `packages/db/src/client.ts` — lazy Prisma client; `packages/db/prisma/schema.prisma` — домен.
- `docs/adr` — ADR, включая приглашения только по инвайтам; `IMPLEMENTATION_PLAN.md` — дорожная карта.
