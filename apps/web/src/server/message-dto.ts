import type { Prisma } from "@pear/db";
import {
  attachmentPreviewLabel,
  messageContentSchema,
  messagePreview,
  type MessageContent,
  type MessageDto,
  type MessageReactionDto,
} from "@pear/shared";

import { attachmentSelect, toAttachmentDto } from "./media-dto";
import { linkPreviewSelect, toLinkPreviewDto } from "./link-preview-dto";
import { pollInclude, toPollDto } from "./poll-dto";
import { slideDeckInclude, toSlideDeckDto } from "./slide-dto";

export const messageAuthorSelect = {
  id: true,
  username: true,
  displayName: true,
  name: true,
  image: true,
} as const;

export const messageInclude = {
  author: { select: messageAuthorSelect },
  attachments: {
    where: { status: "READY" },
    select: attachmentSelect,
  },
  reactions: { select: { emoji: true, userId: true } },
  poll: { include: pollInclude },
  slideDeck: { include: slideDeckInclude },
  linkPreview: { select: linkPreviewSelect },
  replyTo: {
    include: {
      author: { select: messageAuthorSelect },
      attachments: {
        where: { status: "READY" },
        select: attachmentSelect,
      },
    },
  },
} satisfies Prisma.MessageInclude;

export type MessageWithRelations = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

export function parseMessageContent(value: Prisma.JsonValue, fallbackText: string): MessageContent {
  const parsed = messageContentSchema.safeParse(value);
  if (parsed.success) {
    return parsed.data;
  }

  const text = fallbackText.trim();
  return text ? [{ type: "text", text }] : [];
}

function replyPreview(
  content: MessageContent,
  attachments: readonly { kind: MessageDto["attachments"][number]["kind"] }[],
): string {
  const text = messagePreview(content, 80);
  if (text) {
    return text;
  }

  if (content.some((node) => node.type === "mention")) {
    return "@упоминание";
  }

  return attachmentPreviewLabel(attachments) || "Вложение";
}

export function groupReactions(
  reactions: readonly { emoji: string; userId: string }[],
  viewerId: string,
): MessageReactionDto[] {
  const grouped = new Map<string, { count: number; me: boolean }>();

  for (const reaction of reactions) {
    const entry = grouped.get(reaction.emoji) ?? { count: 0, me: false };
    entry.count += 1;
    if (reaction.userId === viewerId) {
      entry.me = true;
    }
    grouped.set(reaction.emoji, entry);
  }

  return [...grouped.entries()]
    .map(([emoji, value]) => ({ emoji, ...value }))
    .sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji));
}

export function toMessageDto(message: MessageWithRelations, viewerId: string): MessageDto {
  const deleted = Boolean(message.deletedAt);
  const content = deleted ? [] : parseMessageContent(message.contentJson, message.contentText);

  return {
    id: message.id,
    chatId: message.chatId,
    authorId: message.authorId,
    type: message.type,
    content,
    contentText: deleted ? "" : message.contentText,
    attachments: deleted ? [] : message.attachments.map(toAttachmentDto),
    clientId: message.clientId,
    createdAt: message.createdAt.toISOString(),
    editedAt: message.editedAt?.toISOString() ?? null,
    deletedAt: message.deletedAt?.toISOString() ?? null,
    pinnedAt: message.pinnedAt?.toISOString() ?? null,
    scheduledFor: message.scheduledFor?.toISOString() ?? null,
    sentAt: message.sentAt?.toISOString() ?? null,
    author: message.author,
    replyTo: message.replyTo
      ? {
          id: message.replyTo.id,
          authorId: message.replyTo.authorId,
          authorName:
            message.replyTo.author.displayName ?? message.replyTo.author.name ?? "Участник",
          preview: message.replyTo.deletedAt
            ? "Сообщение удалено"
            : replyPreview(
                parseMessageContent(message.replyTo.contentJson, message.replyTo.contentText),
                message.replyTo.attachments,
              ),
          deleted: Boolean(message.replyTo.deletedAt),
        }
      : null,
    reactions: deleted ? [] : groupReactions(message.reactions, viewerId),
    poll: deleted || !message.poll ? null : toPollDto(message.poll),
    slideDeck: deleted || !message.slideDeck ? null : toSlideDeckDto(message.slideDeck),
    linkPreview: deleted ? null : toLinkPreviewDto(message.linkPreview),
  };
}
