import { pingDatabase } from "@pear/db";
import {
  getServerEnv,
  type ComponentHealth,
  type HealthCheckName,
  type HealthReport,
} from "@pear/shared";
import Redis from "ioredis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CHECK_TIMEOUT_MS = 2_000;

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }

  const parts = [error.message.trim()];
  const code = (error as { code?: unknown }).code;

  if (typeof code === "string" || typeof code === "number") {
    parts.push(`code=${code}`);
  }

  if (error.cause instanceof Error && error.cause.message) {
    parts.push(error.cause.message);
  }

  return parts.filter(Boolean).join(" · ");
}

async function withTimeout<T>(task: Promise<T>, timeoutMs = CHECK_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs} ms`)), timeoutMs);
  });

  try {
    return await Promise.race([task, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function checkDatabase(): Promise<ComponentHealth> {
  const startedAt = performance.now();

  try {
    await withTimeout(pingDatabase());
    return { status: "up", latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    return {
      status: "down",
      latencyMs: Math.round(performance.now() - startedAt),
      error: errorMessage(error),
    };
  }
}

async function checkRedis(url: string): Promise<ComponentHealth> {
  const startedAt = performance.now();
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: CHECK_TIMEOUT_MS,
    commandTimeout: CHECK_TIMEOUT_MS,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });

  redis.on("error", () => {
    // The connection error is reported through the health payload.
  });

  try {
    await withTimeout(redis.connect());
    await withTimeout(redis.ping());
    return { status: "up", latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    return {
      status: "down",
      latencyMs: Math.round(performance.now() - startedAt),
      error: errorMessage(error),
    };
  } finally {
    redis.disconnect();
  }
}

async function checkStorage(endpoint: string): Promise<ComponentHealth> {
  const startedAt = performance.now();

  try {
    const response = await fetch(new URL("/minio/health/live", endpoint), {
      cache: "no-store",
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`MinIO health returned HTTP ${response.status}`);
    }

    return { status: "up", latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    return {
      status: "down",
      latencyMs: Math.round(performance.now() - startedAt),
      error: errorMessage(error),
    };
  }
}

export async function GET(): Promise<Response> {
  const env = getServerEnv();

  const [database, redis, storage] = await Promise.all([
    checkDatabase(),
    checkRedis(env.REDIS_URL),
    checkStorage(env.S3_ENDPOINT),
  ]);

  const checks: Record<HealthCheckName, ComponentHealth> = { database, redis, storage };
  const healthy = Object.values(checks).every((check) => check.status === "up");

  const report: HealthReport = {
    status: healthy ? "ok" : "degraded",
    checks,
    version: process.env.npm_package_version ?? "0.1.0",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  };

  return Response.json(report, {
    status: healthy ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
