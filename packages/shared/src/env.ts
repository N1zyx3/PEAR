import { z } from "zod";

export const logLevelSchema = z.enum([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
]);

/** Only valid for local development; production refuses to start with it. */
export const DEV_BETTER_AUTH_SECRET = "pear-development-secret-change-me-0123456789abcdef";

export const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_URL: z.url().default("http://localhost:3000"),

    BETTER_AUTH_SECRET: z
      .string()
      .min(32, "BETTER_AUTH_SECRET must be at least 32 characters")
      .default(DEV_BETTER_AUTH_SECRET),
    BETTER_AUTH_URL: z.url().optional(),

    DATABASE_URL: z.string().min(1).default("postgresql://pear:pear@localhost:5432/pear"),

    REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
    REALTIME_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),

    S3_ENDPOINT: z.url().default("http://localhost:9000"),
    S3_PUBLIC_URL: z.url().optional(),
    S3_REGION: z.string().min(1).default("us-east-1"),
    S3_BUCKET: z.string().min(1).default("pear-media"),
    S3_ACCESS_KEY: z.string().min(1).default("pear"),
    S3_SECRET_KEY: z.string().min(1).default("pear-dev-secret"),

    MEDIA_MAX_IMAGE_MB: z.coerce.number().int().min(1).max(2048).default(20),
    MEDIA_MAX_VIDEO_MB: z.coerce.number().int().min(1).max(4096).default(250),
    MEDIA_MAX_AUDIO_MB: z.coerce.number().int().min(1).max(2048).default(50),
    MEDIA_MAX_VOICE_MB: z.coerce.number().int().min(1).max(2048).default(50),
    MEDIA_MAX_FILE_MB: z.coerce.number().int().min(1).max(4096).default(100),
    MEDIA_PRESIGN_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
    MEDIA_ORPHAN_TTL_HOURS: z.coerce
      .number()
      .int()
      .min(1)
      .max(24 * 30)
      .default(24),
    MEDIA_CLEANUP_SECRET: z.string().min(16).optional(),

    // Bearer secret for worker-triggered maintenance endpoints (scheduled
    // messages, reminders, push delivery). Leave unset to disable them.
    MAINTENANCE_SECRET: z.string().min(16).optional(),
    WORKER_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(3600).default(10),
    WORKER_PORT: z.coerce.number().int().min(1).max(65_535).default(3002),

    // Web Push (VAPID). Generate once with `pnpm web-push generate-vapid-keys`.
    VAPID_PUBLIC_KEY: z.string().min(1).optional(),
    VAPID_PRIVATE_KEY: z.string().min(1).optional(),
    VAPID_SUBJECT: z.string().min(1).default("mailto:admin@example.com"),

    LOG_LEVEL: logLevelSchema.default("info"),

    // Set by Next.js during `next build`; lets the build run with local
    // defaults while a production server still refuses the development secret.
    NEXT_PHASE: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (
      env.NODE_ENV === "production" &&
      env.NEXT_PHASE !== "phase-production-build" &&
      env.BETTER_AUTH_SECRET === DEV_BETTER_AUTH_SECRET
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_SECRET"],
        message: "Set a unique BETTER_AUTH_SECRET in production",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export type EnvSource = Record<string, string | undefined>;

export function parseServerEnv(source: EnvSource = process.env): ServerEnv {
  const result = serverEnvSchema.safeParse(source);

  if (!result.success) {
    throw new Error(`Invalid server environment:\n${z.prettifyError(result.error)}`);
  }

  return result.data;
}

let cachedServerEnv: ServerEnv | undefined;

/** Returns validated server env, caching the result for the process lifetime. */
export function getServerEnv(source: EnvSource = process.env): ServerEnv {
  cachedServerEnv ??= parseServerEnv(source);
  return cachedServerEnv;
}

export const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default("Г.Р.У.Ш.А."),
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_REALTIME_URL: z.url().default("http://localhost:3001"),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().min(1).optional(),
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;

export function parseClientEnv(source: EnvSource): ClientEnv {
  const result = clientEnvSchema.safeParse(source);

  if (!result.success) {
    throw new Error(`Invalid client environment:\n${z.prettifyError(result.error)}`);
  }

  return result.data;
}
