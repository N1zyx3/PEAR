# AGENTS.md

## Core Rules

- **Stack:** pnpm workspaces, Node.js >= 22, TypeScript strict, Next.js 16 (App Router, standalone), React 19, Prisma 7 + PostgreSQL, Redis, MinIO/S3, Tailwind CSS 4, Zod 4, Vitest.
- **Structure:** `apps/web` (UI + tRPC/REST), future `apps/realtime` / `apps/worker`; `packages/db` (Prisma), `packages/shared` (env, types, Zod), `packages/config` (tsconfig presets).
- **Commands:** `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format`; DB: `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:migrate:deploy`, `pnpm db:studio`; infra: `pnpm infra:up`, `pnpm infra:down`.
- **Conventions:** UTC in DB + IANA timezone per user; UUIDv7 for app entities; validate at every boundary with Zod; never render raw HTML; server is the source of truth for permissions and mentions; soft-delete users/messages.
- **Prisma:** schema lives in `packages/db/prisma/schema.prisma`; client is generated to `packages/db/src/generated/prisma` (gitignored); run `pnpm db:generate` after schema changes. Custom SQL (FTS GIN, CHECK constraints) is appended to migrations.
- **Env:** root `.env` (see `.env.example`), validated in `packages/shared/src/env.ts`; never commit secrets; only `NEXT_PUBLIC_*` may reach the client.

## Project Navigation

- `apps/web/src/app` — маршруты: `/setup`, `/login`, `/join/[code]`, workspace console, `/api/auth`, `/api/register`, `/api/trpc`.
- `apps/web/src/server/auth.ts` — Better Auth: Prisma adapter, username plugin, rate limit, database hooks.
- `apps/web/src/server/auth-hooks.ts` — bootstrap workspace, инвайты, компенсация неудачной регистрации, бан сессий.
- `apps/web/src/server/trpc` — контекст, protected/permission procedures и роутеры `workspace`, `members`, `roles`, `invites`, `profile`, `audit`.
- `apps/web/src/components` — формы входа/регистрации, консоль workspace.
- `packages/shared/src/permissions.ts` — список прав и permission engine (юнит-тесты рядом).
- `packages/shared/src/identity.ts`, `workspace.ts` — Zod-схемы границ.
- `packages/db/src/client.ts` — lazy Prisma client; `packages/db/prisma/schema.prisma` — домен.
- `docs/adr` — ADR, включая приглашения только по инвайтам; `IMPLEMENTATION_PLAN.md` — дорожная карта.
