# AGENTS.md

## Core Rules

- **Stack:** pnpm workspaces, Node.js >= 22, TypeScript strict, Next.js 16 (App Router, standalone), React 19, Prisma 7 + PostgreSQL, Redis, MinIO/S3, Tailwind CSS 4, Zod 4, Vitest.
- **Structure:** `apps/web` (UI + tRPC/REST), future `apps/realtime` / `apps/worker`; `packages/db` (Prisma), `packages/shared` (env, types, Zod), `packages/config` (tsconfig presets).
- **Commands:** `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format`; DB: `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:migrate:deploy`, `pnpm db:studio`; infra: `pnpm infra:up`, `pnpm infra:down`.
- **Conventions:** UTC in DB + IANA timezone per user; UUIDv7 for app entities; validate at every boundary with Zod; never render raw HTML; server is the source of truth for permissions and mentions; soft-delete users/messages.
- **Prisma:** schema lives in `packages/db/prisma/schema.prisma`; client is generated to `packages/db/src/generated/prisma` (gitignored); run `pnpm db:generate` after schema changes. Custom SQL (FTS GIN, CHECK constraints) is appended to migrations.
- **Env:** root `.env` (see `.env.example`), validated in `packages/shared/src/env.ts`; never commit secrets; only `NEXT_PUBLIC_*` may reach the client.

## Project Navigation

- `apps/web/src/app` — App Router pages and route handlers (`/api/health`).
- `apps/web/src/env/client.ts` — validated public env.
- `packages/db/src/client.ts` — lazy Prisma client with `PrismaPg` adapter.
- `packages/db/prisma/migrations` — SQL migrations (including FTS index/checks).
- `packages/shared/src` — env schemas, health types.
- `packages/config/tsconfig` — shared TypeScript presets.
- `infra/compose.dev.yml` — Postgres, Redis, MinIO for local development.
- `docs/adr` — architecture decisions; `IMPLEMENTATION_PLAN.md` — roadmap.
