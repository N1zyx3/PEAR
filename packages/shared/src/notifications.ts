import { z } from "zod";

import { minuteOfDayInZone } from "./datetimes";

export const notificationTypeSchema = z.enum([
  "MENTION",
  "ROLE_MENTION",
  "EVERYONE",
  "HERE",
  "REPLY",
  "DM",
  "SYSTEM",
]);

export type NotificationTypeName = z.infer<typeof notificationTypeSchema>;

export const notificationLevelSchema = z.enum(["ALL", "MENTIONS", "MUTE"]);
export type NotificationLevelName = z.infer<typeof notificationLevelSchema>;

export const notificationListInputSchema = z.object({
  cursor: z.string().max(256).optional(),
  limit: z.number().int().min(1).max(100).default(30),
  unreadOnly: z.boolean().default(false),
  onlyMentions: z.boolean().default(false),
});

export type NotificationListInput = z.infer<typeof notificationListInputSchema>;

export const notificationIdInputSchema = z.object({ notificationId: z.uuid() });

export const notificationSettingsUpdateSchema = z
  .object({
    level: notificationLevelSchema.optional(),
    pushEnabled: z.boolean().optional(),
    dndEnabled: z.boolean().optional(),
    dndStartMinute: z.number().int().min(0).max(1439).nullable().optional(),
    dndEndMinute: z.number().int().min(0).max(1439).nullable().optional(),
  })
  .refine(
    (input) =>
      !input.dndEnabled ||
      (input.dndStartMinute !== null &&
        input.dndStartMinute !== undefined &&
        input.dndEndMinute !== null &&
        input.dndEndMinute !== undefined),
    { message: "Для тихих часов укажите начало и конец", path: ["dndStartMinute"] },
  );

export type NotificationSettingsUpdateInput = z.infer<typeof notificationSettingsUpdateSchema>;

export const pushSubscribeInputSchema = z.object({
  endpoint: z.url().max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(512),
  }),
  userAgent: z.string().trim().max(512).optional(),
});

export type PushSubscribeInput = z.infer<typeof pushSubscribeInputSchema>;

export const pushUnsubscribeInputSchema = z.object({
  endpoint: z.url().max(2048),
});

export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeInputSchema>;

export const reminderCreateInputSchema = z.object({
  messageId: z.uuid().nullable().optional(),
  remindAt: z.iso.datetime({ offset: true }),
  note: z.string().trim().max(500).nullable().optional(),
});

export type ReminderCreateInput = z.infer<typeof reminderCreateInputSchema>;

export const reminderIdInputSchema = z.object({ reminderId: z.uuid() });

export const reminderListInputSchema = z.object({
  limit: z.number().int().min(1).max(100).default(50),
  includeSent: z.boolean().default(false),
});

export type ReminderListInput = z.infer<typeof reminderListInputSchema>;

export const scheduledMessageInputSchema = z.object({
  messageId: z.uuid(),
});

// ── DTOs ────────────────────────────────────────────────────────────────────

export interface NotificationActorDto {
  id: string;
  username: string | null;
  displayName: string | null;
  name: string;
  image: string | null;
}

export interface NotificationChatDto {
  id: string;
  name: string | null;
  type: "DM" | "GROUP" | "CHANNEL";
  displayName: string;
}

export interface NotificationMessageDto {
  id: string;
  preview: string;
  deleted: boolean;
}

export interface NotificationDto {
  id: string;
  type: NotificationTypeName;
  payload: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
  actor: NotificationActorDto | null;
  chat: NotificationChatDto | null;
  message: NotificationMessageDto | null;
}

export interface NotificationSettingsDto {
  level: NotificationLevelName;
  pushEnabled: boolean;
  dndEnabled: boolean;
  dndStartMinute: number | null;
  dndEndMinute: number | null;
  pushConfigured: boolean;
  pushSubscriptions: number;
  publicKey: string | null;
}

export interface PushStateDto {
  configured: boolean;
  publicKey: string | null;
  subscriptions: number;
}

// ── Delivery rules ──────────────────────────────────────────────────────────

/** Notification kinds ordered from strongest to weakest. */
const NOTIFICATION_PRIORITY: readonly NotificationTypeName[] = [
  "MENTION",
  "ROLE_MENTION",
  "EVERYONE",
  "HERE",
  "REPLY",
  "DM",
  "SYSTEM",
];

export interface MentionFacts {
  directMention: boolean;
  roleMention: boolean;
  everyone: boolean;
  here: boolean;
  reply: boolean;
  directMessage: boolean;
}

/**
 * Collapses all reasons a user may be notified about one message into the
 * single strongest type. Keeps one notification row per message per user.
 */
export function resolveNotificationType(facts: MentionFacts): NotificationTypeName | null {
  if (facts.directMention) return "MENTION";
  if (facts.roleMention) return "ROLE_MENTION";
  if (facts.everyone) return "EVERYONE";
  if (facts.reply) return "REPLY";
  if (facts.here) return "HERE";
  if (facts.directMessage) return "DM";
  return null;
}

export interface NotificationDecisionInput {
  type: NotificationTypeName;
  /** Per-chat level takes priority over the account-wide default. */
  chatLevel?: NotificationLevelName | null;
  accountLevel?: NotificationLevelName | null;
}

export interface NotificationDecision {
  create: boolean;
  /** In-app notification exists but push is suppressed by mute/DND level. */
  reason: "allowed" | "muted" | "level" | "ambient";
}

const MENTION_TYPES = new Set<NotificationTypeName>([
  "MENTION",
  "ROLE_MENTION",
  "EVERYONE",
  "HERE",
  "REPLY",
  "DM",
]);

/**
 * MUTE suppresses everything. MENTIONS keeps mentions, replies and DMs.
 * A regular message in an ALL channel creates an ambient notification.
 */
export function decideNotification(input: NotificationDecisionInput): NotificationDecision {
  const level = input.chatLevel ?? input.accountLevel ?? "ALL";

  if (level === "MUTE") {
    return { create: false, reason: "muted" };
  }

  if (level === "MENTIONS" && !MENTION_TYPES.has(input.type)) {
    return { create: false, reason: "level" };
  }

  return { create: true, reason: "allowed" };
}

export interface DndInput {
  enabled: boolean;
  startMinute: number | null;
  endMinute: number | null;
  timezone: string;
  now?: Date;
}

/**
 * Quiet hours are stored as minutes from local midnight and support ranges
 * that cross midnight (22:00–08:00). An equal start/end means all day.
 */
export function isDndActive(input: DndInput): boolean {
  if (!input.enabled) {
    return false;
  }

  const start = input.startMinute;
  const end = input.endMinute;
  if (start === null || end === null) {
    return false;
  }

  if (start === end) {
    return true;
  }

  const current = minuteOfDayInZone(input.now ?? new Date(), input.timezone);
  return start < end ? current >= start && current < end : current >= start || current < end;
}

/** Push is allowed only when the in-app notification is allowed and DND is off. */
export function canSendPush(input: {
  decision: NotificationDecision;
  dndActive: boolean;
  pushEnabled: boolean;
}): boolean {
  return input.decision.create && input.pushEnabled && !input.dndActive;
}

export interface PushPayloadInput {
  title: string;
  body: string;
  chatId?: string | null;
  messageId?: string | null;
  notificationId: string;
  tag?: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  notificationId: string;
  chatId: string | null;
  messageId: string | null;
  tag: string;
}

/** Wire payload consumed by the service worker `push` handler. */
export function buildPushPayload(input: PushPayloadInput): PushPayload {
  const chatId = input.chatId ?? null;
  return {
    title: input.title,
    body: input.body.slice(0, 180),
    url: chatId ? `/?chat=${encodeURIComponent(chatId)}` : "/",
    notificationId: input.notificationId,
    chatId,
    messageId: input.messageId ?? null,
    tag: input.tag ?? `pear-${chatId ?? "notification"}`,
  };
}

export function notificationPriority(type: NotificationTypeName): number {
  const index = NOTIFICATION_PRIORITY.indexOf(type);
  return index === -1 ? NOTIFICATION_PRIORITY.length : index;
}
