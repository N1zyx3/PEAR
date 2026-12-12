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

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),

  DATABASE_URL: z.string().min(1).default("postgresql://pear:pear@localhost:5432/pear"),

  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),

  S3_ENDPOINT: z.url().default("http://localhost:9000"),
  S3_PUBLIC_URL: z.url().optional(),
  S3_REGION: z.string().min(1).default("us-east-1"),
  S3_BUCKET: z.string().min(1).default("pear-media"),
  S3_ACCESS_KEY: z.string().min(1).default("pear"),
  S3_SECRET_KEY: z.string().min(1).default("pear-dev-secret"),

  LOG_LEVEL: logLevelSchema.default("info"),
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
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;

export function parseClientEnv(source: EnvSource): ClientEnv {
  const result = clientEnvSchema.safeParse(source);

  if (!result.success) {
    throw new Error(`Invalid client environment:\n${z.prettifyError(result.error)}`);
  }

  return result.data;
}
