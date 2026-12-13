import { z } from "zod";

const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "root",
  "system",
  "pear",
  "pear-bot",
  "everyone",
  "here",
  "support",
]);

export const usernameSchema = z
  .string()
  .trim()
  .min(3, "Имя пользователя: минимум 3 символа")
  .max(32, "Имя пользователя: максимум 32 символа")
  .regex(
    /^[a-z0-9](?:[a-z0-9_.]*[a-z0-9])?$/i,
    "Только латиница, цифры, точка и подчёркивание",
  )
  .transform((value) => value.toLowerCase())
  .refine((value) => !RESERVED_USERNAMES.has(value), "Это имя зарезервировано");

export const passwordSchema = z
  .string()
  .min(8, "Пароль: минимум 8 символов")
  .max(128, "Пароль: максимум 128 символов");

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "Укажите отображаемое имя")
  .max(64, "Имя: максимум 64 символа");

export const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("ru-RU", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Неизвестная часовая зона");

export const localeSchema = z.enum(["ru", "en"]);

export const emailSchema = z.email("Некорректный email");

export const registerInputSchema = z.object({
  inviteCode: z.string().trim().min(1).max(64).optional(),
  username: usernameSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
  email: emailSchema.optional(),
  timezone: timezoneSchema.default("UTC"),
  locale: localeSchema.default("ru"),
});

export type RegisterInput = z.infer<typeof registerInputSchema>;

export const loginInputSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(128),
});

export type LoginInput = z.infer<typeof loginInputSchema>;

export const profileUpdateSchema = z.object({
  displayName: displayNameSchema.optional(),
  bio: z.string().trim().max(500, "Биография: максимум 500 символов").nullable().optional(),
  image: z.url("Аватар должен быть ссылкой").nullable().optional(),
  timezone: timezoneSchema.optional(),
  locale: localeSchema.optional(),
});

export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export const profileSchema = z.object({
  id: z.string(),
  username: z.string().nullable(),
  displayUsername: z.string().nullable(),
  displayName: z.string().nullable(),
  name: z.string(),
  email: z.string().nullable(),
  image: z.string().nullable(),
  bio: z.string().nullable(),
  timezone: z.string(),
  locale: localeSchema,
  createdAt: z.date(),
});

export type Profile = z.infer<typeof profileSchema>;
