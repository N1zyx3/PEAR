# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
ENV NODE_ENV=production
ARG SERVICE=realtime
ENV SERVICE=$SERVICE
EXPOSE 3001 3002
CMD ["sh", "-c", "pnpm --filter @pear/$SERVICE start"]
