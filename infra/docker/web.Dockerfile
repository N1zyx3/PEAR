# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app

FROM base AS build
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_REALTIME_URL
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ARG NEXT_PUBLIC_APP_NAME
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_REALTIME_URL=$NEXT_PUBLIC_REALTIME_URL
ENV NEXT_PUBLIC_VAPID_PUBLIC_KEY=$NEXT_PUBLIC_VAPID_PUBLIC_KEY
ENV NEXT_PUBLIC_APP_NAME=$NEXT_PUBLIC_APP_NAME
# Placeholder server env for `next build`; values are never used at runtime.
ENV DATABASE_URL=postgresql://pear:pear@localhost:5432/pear
ENV REDIS_URL=redis://localhost:6379
ENV APP_URL=http://localhost:3000
ENV BETTER_AUTH_URL=http://localhost:3000
ENV BETTER_AUTH_SECRET=build-time-placeholder-secret-at-least-32-chars
ENV S3_ENDPOINT=http://localhost:9000
ENV S3_PUBLIC_URL=http://localhost:9000
ENV S3_REGION=us-east-1
ENV S3_BUCKET=pear-media
ENV S3_ACCESS_KEY=pear
ENV S3_SECRET_KEY=pear-dev-secret
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @pear/web build

FROM node:22-bookworm-slim AS runner
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
WORKDIR /app
RUN groupadd --system --gid 1001 pear && useradd --system --uid 1001 --gid pear pear
COPY --from=build --chown=pear:pear /app/apps/web/.next/standalone ./
COPY --from=build --chown=pear:pear /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=pear:pear /app/apps/web/public ./apps/web/public
USER pear
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
