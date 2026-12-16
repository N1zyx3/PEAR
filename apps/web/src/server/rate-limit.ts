import { TRPCError } from "@trpc/server";
import { getServerEnv } from "@pear/shared";
import Redis from "ioredis";

let limiter: Redis | null = null;

function getLimiter(): Redis {
  if (limiter) {
    return limiter;
  }

  limiter = new Redis(getServerEnv().REDIS_URL, {
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    lazyConnect: false,
  });

  limiter.on("error", (error) => {
    console.error("[rate-limit] redis error", error.message);
  });

  return limiter;
}

export interface RateLimitRule {
  /** Logical endpoint name, e.g. `messages.send`. */
  scope: string;
  /** User id or client IP. */
  identifier: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Fixed-window counter in Redis. Fails open when Redis is unavailable: losing
 * throttling is preferable to blocking every message during an outage.
 */
export async function consumeRateLimit(rule: RateLimitRule): Promise<RateLimitResult> {
  const key = `pear:rl:${rule.scope}:${rule.identifier}`;

  try {
    const redis = getLimiter();
    const results = await redis.multi().incr(key).pttl(key).exec();
    const count = Number(results?.[0]?.[1] ?? 1);
    let ttlMs = Number(results?.[1]?.[1] ?? -1);

    if (ttlMs < 0) {
      const windowMs = rule.windowSeconds * 1000;
      await redis.pexpire(key, windowMs);
      ttlMs = windowMs;
    }

    const allowed = count <= rule.limit;

    return {
      allowed,
      count,
      remaining: Math.max(0, rule.limit - count),
      retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)),
    };
  } catch (error) {
    console.error(
      "[rate-limit] check failed; allowing request",
      error instanceof Error ? error.message : error,
    );

    return { allowed: true, count: 0, remaining: rule.limit, retryAfterSeconds: 0 };
  }
}

export async function enforceRateLimit(rule: RateLimitRule): Promise<void> {
  const result = await consumeRateLimit(rule);

  if (!result.allowed) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: `Слишком часто. Повторите через ${result.retryAfterSeconds} с`,
    });
  }
}
