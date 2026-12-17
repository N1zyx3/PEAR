import { z } from "zod";

/**
 * Mini-apps ("приложения") run inside a sandboxed iframe (`sandbox="allow-scripts"`)
 * and never touch the network or cookies directly: every capability call is a
 * `postMessage` request that the host page validates and forwards to tRPC with
 * the user's own session. Scopes only limit what the host is willing to forward.
 */
export const MINI_APP_CHANNEL = "pear-mini-app/1";

export const MINI_APP_SCOPES = [
  "workspace.read",
  "members.read",
  "chats.read",
  "messages.read",
  "storage",
] as const;

export type MiniAppScope = (typeof MINI_APP_SCOPES)[number];

export const miniAppScopeSchema = z.enum(MINI_APP_SCOPES);

/** Scope list from a manifest or an install; duplicates and unknown values are dropped. */
export const miniAppScopesSchema = z.array(miniAppScopeSchema).max(MINI_APP_SCOPES.length);

export function isMiniAppScope(value: string): value is MiniAppScope {
  return (MINI_APP_SCOPES as readonly string[]).includes(value);
}

export function normalizeMiniAppScopes(values: readonly string[]): MiniAppScope[] {
  return [...new Set(values.filter(isMiniAppScope))];
}

/** True when every requested scope was declared by the app and granted on install. */
export function hasMiniAppScopes(
  granted: readonly string[],
  required: readonly MiniAppScope[],
): boolean {
  const set = new Set(normalizeMiniAppScopes(granted));
  return required.every((scope) => set.has(scope));
}

export interface MiniAppScopeDetails {
  label: string;
  description: string;
}

export const MINI_APP_SCOPE_DETAILS: Record<MiniAppScope, MiniAppScopeDetails> = {
  "workspace.read": {
    label: "Сведения о пространстве",
    description: "Название, адрес и количество участников рабочего пространства.",
  },
  "members.read": {
    label: "Список участников",
    description: "Имена, ники, аватары и роли участников — без email и сессий.",
  },
  "chats.read": {
    label: "Список каналов",
    description: "Группы и каналы, к которым у вас есть доступ. Личные диалоги скрыты.",
  },
  "messages.read": {
    label: "Чтение сообщений",
    description: "Последние сообщения доступных вам групп и каналов.",
  },
  storage: {
    label: "Собственное хранилище",
    description: "До 64 КБ данных приложения, общих для всего пространства.",
  },
};

export const MINI_APP_METHODS = [
  "workspace.get",
  "members.list",
  "chats.list",
  "messages.recent",
  "storage.get",
  "storage.set",
] as const;

export type MiniAppMethod = (typeof MINI_APP_METHODS)[number];

/** `null` means the method is harmless and needs no scope (kept for future additions). */
export const MINI_APP_METHOD_SCOPES: Record<MiniAppMethod, MiniAppScope | null> = {
  "workspace.get": "workspace.read",
  "members.list": "members.read",
  "chats.list": "chats.read",
  "messages.recent": "messages.read",
  "storage.get": "storage",
  "storage.set": "storage",
};

export const MINI_APP_STORAGE_MAX_KEYS = 100;
export const MINI_APP_STORAGE_MAX_VALUE_BYTES = 16 * 1024;
export const MINI_APP_STORAGE_MAX_TOTAL_BYTES = 64 * 1024;

export const miniAppStorageKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_.-]{0,63}$/, "Ключ хранилища: латиница, цифры, точка, дефис");

export const miniAppSlugSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,31}$/, "Недопустимый идентификатор приложения");

/** JSON byte size, or `null` when the value cannot be stored as JSON at all. */
export function jsonByteSize(value: unknown): number | null {
  try {
    const text = JSON.stringify(value);
    if (text === undefined) {
      return null;
    }
    return new TextEncoder().encode(text).length;
  } catch {
    return null;
  }
}

export interface MiniAppStorageWriteOk {
  ok: true;
  storage: Record<string, unknown>;
}

export interface MiniAppStorageWriteError {
  ok: false;
  reason: string;
}

/**
 * Pure storage update: validates the key, per-value size and the total budget.
 * The router persists the returned record so callers never write partial state.
 */
export function writeMiniAppStorage(
  storage: Readonly<Record<string, unknown>>,
  key: string,
  value: unknown,
): MiniAppStorageWriteOk | MiniAppStorageWriteError {
  if (!miniAppStorageKeySchema.safeParse(key).success) {
    return { ok: false, reason: "Недопустимый ключ хранилища" };
  }

  const valueBytes = jsonByteSize(value);
  if (valueBytes === null) {
    return { ok: false, reason: "Значение должно быть сериализуемым в JSON" };
  }

  if (valueBytes > MINI_APP_STORAGE_MAX_VALUE_BYTES) {
    return { ok: false, reason: "Значение больше 16 КБ" };
  }

  const keys = Object.keys(storage);
  if (!keys.includes(key) && keys.length >= MINI_APP_STORAGE_MAX_KEYS) {
    return { ok: false, reason: "В хранилище уже 100 ключей" };
  }

  const next: Record<string, unknown> = { ...storage, [key]: value };
  const total = Object.keys(next).reduce((sum, name) => {
    const size = jsonByteSize(next[name]) ?? 0;
    return sum + name.length + size;
  }, 0);

  if (total > MINI_APP_STORAGE_MAX_TOTAL_BYTES) {
    return { ok: false, reason: "Хранилище приложения переполнено (64 КБ)" };
  }

  return { ok: true, storage: next };
}

export const miniAppInstallInputSchema = z.object({
  slug: miniAppSlugSchema,
  scopes: miniAppScopesSchema.default([]),
});

export type MiniAppInstallInput = z.infer<typeof miniAppInstallInputSchema>;

export const miniAppSlugInputSchema = z.object({ slug: miniAppSlugSchema });

export type MiniAppSlugInput = z.infer<typeof miniAppSlugInputSchema>;

export const miniAppEnabledInputSchema = z.object({
  slug: miniAppSlugSchema,
  enabled: z.boolean(),
});

export type MiniAppEnabledInput = z.infer<typeof miniAppEnabledInputSchema>;

export const miniAppCallInputSchema = z.object({
  slug: miniAppSlugSchema,
  method: z.enum(MINI_APP_METHODS),
  params: z.unknown().optional(),
});

export type MiniAppCallInput = z.infer<typeof miniAppCallInputSchema>;

const emptyParamsSchema = z.object({}).strict().optional().default({});

export const miniAppMethodSchemas = {
  "workspace.get": emptyParamsSchema,
  "members.list": emptyParamsSchema,
  "chats.list": emptyParamsSchema,
  "messages.recent": z
    .object({
      chatId: z.uuid(),
      limit: z.number().int().min(1).max(50).default(20),
    })
    .strict(),
  "storage.get": z
    .object({
      key: miniAppStorageKeySchema,
    })
    .strict(),
  "storage.set": z
    .object({
      key: miniAppStorageKeySchema,
      value: z.unknown(),
    })
    .strict(),
} satisfies Record<MiniAppMethod, z.ZodType>;

export interface MiniAppDefinition {
  slug: string;
  name: string;
  description: string;
  version: string;
  author: string;
  icon: string;
  scopes: readonly MiniAppScope[];
}

/**
 * Built-in registry. Definitions live in code so a fresh install always sees
 * the same catalog; rows in `mini_apps` are upserted lazily on first listing.
 */
export const BUILT_IN_MINI_APPS: readonly MiniAppDefinition[] = [
  {
    slug: "notes",
    name: "Блокнот бригады",
    description:
      "Общие заметки смены прямо в терминале. Данные лежат в хранилище приложения и не покидают ваш сервер.",
    version: "1.0.0",
    author: "Г.Р.У.Ш.А.",
    icon: "✎",
    scopes: ["storage"],
  },
  {
    slug: "duty",
    name: "Дежурный по связи",
    description:
      "Недельный график дежурств: выберите ответственного на каждый день из участников пространства.",
    version: "1.0.0",
    author: "Г.Р.У.Ш.А.",
    icon: "◷",
    scopes: ["storage", "members.read", "workspace.read"],
  },
  {
    slug: "digest",
    name: "Пульс каналов",
    description:
      "Сводка последних сообщений по доступным каналам и группам. Только чтение, без личных диалогов.",
    version: "1.0.0",
    author: "Г.Р.У.Ш.А.",
    icon: "≋",
    scopes: ["chats.read", "messages.read"],
  },
];

export function findMiniAppDefinition(slug: string): MiniAppDefinition | null {
  return BUILT_IN_MINI_APPS.find((app) => app.slug === slug) ?? null;
}

// ── postMessage protocol ─────────────────────────────────────────────────────

export interface MiniAppUser {
  id: string;
  displayName: string;
  username: string | null;
  timezone: string;
}

export interface MiniAppInitMessage {
  channel: typeof MINI_APP_CHANNEL;
  kind: "init";
  app: { slug: string; name: string; icon: string; scopes: MiniAppScope[] };
  user: MiniAppUser;
  locale: "ru" | "en";
}

export interface MiniAppRequest {
  channel: typeof MINI_APP_CHANNEL;
  kind: "request";
  id: string;
  method: MiniAppMethod;
  params?: unknown;
}

export interface MiniAppResponse {
  channel: typeof MINI_APP_CHANNEL;
  kind: "response";
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { message: string };
}

export const miniAppRequestSchema = z.object({
  channel: z.literal(MINI_APP_CHANNEL),
  kind: z.literal("request"),
  id: z.string().min(1).max(64),
  method: z.enum(MINI_APP_METHODS),
  params: z.unknown().optional(),
});

/** Host-side guard: anything that is not a well-formed request is ignored. */
export function parseMiniAppRequest(value: unknown): MiniAppRequest | null {
  const parsed = miniAppRequestSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
