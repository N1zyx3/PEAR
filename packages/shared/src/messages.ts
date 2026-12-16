import { z } from "zod";

import { mediaAttachmentIdsSchema } from "./media";
import { pollCreateInputSchema } from "./polls";
import { slideDeckInputSchema } from "./slides";

/**
 * Message bodies are stored as a structured AST instead of raw HTML. The
 * server derives plain text (for search and previews) and mention rows from
 * this AST, so a client cannot forge a mention by typing "@role" as text.
 *
 * Nodes are intentionally small: text and mentions. Rich media lives in the
 * `Attachment` / `SlideDeck` / `Poll` tables, not inside the content blob.
 */
export const MAX_MESSAGE_TEXT_LENGTH = 8000;
export const MAX_MESSAGE_NODES = 200;
export const MAX_MESSAGE_TEXT_NODE_LENGTH = 4000;

export const messageTextNodeSchema = z.object({
  type: z.literal("text"),
  text: z.string().min(1).max(MAX_MESSAGE_TEXT_NODE_LENGTH),
});

export const messageUserMentionNodeSchema = z.object({
  type: z.literal("mention"),
  kind: z.literal("user"),
  userId: z.uuid(),
});

export const messageRoleMentionNodeSchema = z.object({
  type: z.literal("mention"),
  kind: z.literal("role"),
  roleId: z.uuid(),
});

export const messageEveryoneMentionNodeSchema = z.object({
  type: z.literal("mention"),
  kind: z.literal("everyone"),
});

export const messageHereMentionNodeSchema = z.object({
  type: z.literal("mention"),
  kind: z.literal("here"),
});

export const messageMentionNodeSchema = z.discriminatedUnion("kind", [
  messageUserMentionNodeSchema,
  messageRoleMentionNodeSchema,
  messageEveryoneMentionNodeSchema,
  messageHereMentionNodeSchema,
]);

export const messageContentNodeSchema = z.union([messageTextNodeSchema, messageMentionNodeSchema]);

export type MessageContentNode = z.infer<typeof messageContentNodeSchema>;
export type MessageTextNode = z.infer<typeof messageTextNodeSchema>;
export type MessageMentionNode = z.infer<typeof messageMentionNodeSchema>;
export type MessageContent = MessageContentNode[];

/** Trim trailing/leading whitespace and collapse runs of blank lines. */
export function normalizeContentText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function contentLimitIssue(content: MessageContentNode[]): boolean {
  const total = content.reduce(
    (sum, node) => sum + (node.type === "text" ? node.text.length : 0),
    0,
  );

  return content.length > MAX_MESSAGE_NODES || total > MAX_MESSAGE_TEXT_LENGTH;
}

/** True when there is at least one mention or some non-whitespace text. */
export function hasMessageContent(content: readonly MessageContentNode[]): boolean {
  return content.some((node) => node.type === "mention" || node.text.trim().length > 0);
}

export const messageContentArraySchema = z
  .array(messageContentNodeSchema)
  .max(MAX_MESSAGE_NODES, "Слишком много фрагментов в сообщении")
  .refine((content) => !contentLimitIssue(content), {
    message: `Сообщение не должно быть длиннее ${MAX_MESSAGE_TEXT_LENGTH} символов`,
  });

export const messageContentSchema = messageContentArraySchema.refine(
  (content) => hasMessageContent(content),
  { message: "Сообщение не должно быть пустым" },
);

/** Plain text used for FTS, notifications and list previews. */
export function messageContentToText(content: readonly MessageContentNode[]): string {
  return normalizeContentText(
    content
      .map((node) => (node.type === "text" ? node.text : ""))
      .join("")
      .replace(/\s+/g, " "),
  );
}

export type ExtractedMention =
  | { type: "USER"; userId: string }
  | { type: "ROLE"; roleId: string }
  | { type: "EVERYONE" }
  | { type: "HERE" };

/** Unique mentions in first-seen order; duplicates collapse. */
export function extractMessageMentions(content: readonly MessageContentNode[]): ExtractedMention[] {
  const result: ExtractedMention[] = [];
  const seen = new Set<string>();

  for (const node of content) {
    if (node.type !== "mention") {
      continue;
    }

    if (node.kind === "user") {
      const key = `user:${node.userId}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.push({ type: "USER", userId: node.userId });
      }
      continue;
    }

    if (node.kind === "role") {
      const key = `role:${node.roleId}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.push({ type: "ROLE", roleId: node.roleId });
      }
      continue;
    }

    if (!seen.has(node.kind)) {
      seen.add(node.kind);
      result.push({ type: node.kind === "everyone" ? "EVERYONE" : "HERE" });
    }
  }

  return result;
}

/** Short single-line preview for chat lists and replies. */
export function messagePreview(content: readonly MessageContentNode[], limit = 120): string {
  const text = messageContentToText(content);
  if (text.length <= limit) {
    return text;
  }

  return `${text.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

// ── Input contracts ─────────────────────────────────────────────────────────

export const messageClientIdSchema = z
  .string()
  .trim()
  .min(8, "clientId слишком короткий")
  .max(64, "clientId слишком длинный");

export const messageSendInputSchema = z
  .object({
    chatId: z.uuid(),
    clientId: messageClientIdSchema,
    content: messageContentArraySchema.default([]),
    attachmentIds: mediaAttachmentIdsSchema,
    replyToId: z.uuid().nullable().optional(),
    /** ISO instant; when in the future the message is stored as scheduled. */
    scheduledFor: z.iso.datetime({ offset: true }).nullable().optional(),
    /** Poll payload; turns the message into `type = POLL`. */
    poll: pollCreateInputSchema.nullable().optional(),
    /** Ordered image attachments; turns the message into `type = SLIDES`. */
    slideDeck: slideDeckInputSchema.nullable().optional(),
  })
  .superRefine((input, ctx) => {
    const hasAttachments = input.attachmentIds.length > 0;

    if (!hasMessageContent(input.content) && !hasAttachments && !input.poll && !input.slideDeck) {
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: "Сообщение не должно быть пустым",
      });
    }

    if (input.poll && input.slideDeck) {
      ctx.addIssue({
        code: "custom",
        path: ["poll"],
        message: "Сообщение не может быть одновременно опросом и слайдами",
      });
    }

    if ((input.poll || input.slideDeck) && hasAttachments) {
      ctx.addIssue({
        code: "custom",
        path: ["attachmentIds"],
        message: "Для опроса и слайдов используйте их собственные вложения",
      });
    }

    if (new Set(input.attachmentIds).size !== input.attachmentIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["attachmentIds"],
        message: "Вложения не должны повторяться",
      });
    }
  });

export type MessageSendInput = z.infer<typeof messageSendInputSchema>;

export const messageListInputSchema = z.object({
  chatId: z.uuid(),
  /** Opaque cursor of the oldest loaded message; older page is returned. */
  cursor: z.string().max(256).optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export type MessageListInput = z.infer<typeof messageListInputSchema>;

export const messageEditInputSchema = z.object({
  messageId: z.uuid(),
  content: messageContentSchema,
});

export type MessageEditInput = z.infer<typeof messageEditInputSchema>;

export const messageIdInputSchema = z.object({ messageId: z.uuid() });

/** A scheduled message can be rescheduled or cancelled by its author. */
export const messageRescheduleInputSchema = z.object({
  messageId: z.uuid(),
  scheduledFor: z.iso.datetime({ offset: true }).nullable(),
});

export type MessageRescheduleInput = z.infer<typeof messageRescheduleInputSchema>;

export const messagePinInputSchema = z.object({
  messageId: z.uuid(),
  pinned: z.boolean(),
});

export const reactionToggleInputSchema = z.object({
  messageId: z.uuid(),
  emoji: z.string().trim().min(1).max(32),
});

export type ReactionToggleInput = z.infer<typeof reactionToggleInputSchema>;

export const searchMessagesInputSchema = z
  .object({
    query: z.string().trim().min(2, "Минимум 2 символа").max(100, "Слишком длинный запрос"),
    chatId: z.uuid().optional(),
    authorId: z.uuid().optional(),
    /** ISO instant; only messages created at or after it are returned. */
    since: z.iso.datetime({ offset: true }).optional(),
    /** ISO instant; only messages created at or before it are returned. */
    until: z.iso.datetime({ offset: true }).optional(),
    hasAttachments: z.boolean().default(false),
    cursor: z.string().max(256).optional(),
    limit: z.number().int().min(1).max(50).default(25),
  })
  .refine(
    (input) =>
      !input.since ||
      !input.until ||
      new Date(input.since).getTime() <= new Date(input.until).getTime(),
    { message: "Начало периода позже его конца", path: ["until"] },
  );

export type SearchMessagesInput = z.infer<typeof searchMessagesInputSchema>;

// ── Unread bookkeeping ──────────────────────────────────────────────────────

export interface UnreadCandidate {
  createdAt: Date | string;
  authorId?: string;
}

/**
 * Counts messages newer than `lastReadAt`. Messages written by the viewer are
 * never unread. Kept pure so the same rule is unit-tested and reused.
 */
export function calculateUnreadCount(
  messages: readonly UnreadCandidate[],
  lastReadAt: Date | string | null,
  viewerId?: string,
): number {
  const threshold = lastReadAt ? new Date(lastReadAt).getTime() : 0;

  return messages.reduce((count, message) => {
    if (viewerId && message.authorId === viewerId) {
      return count;
    }

    return new Date(message.createdAt).getTime() > threshold ? count + 1 : count;
  }, 0);
}
