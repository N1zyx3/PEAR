import type { Prisma } from "@pear/db";
import { attachmentPreviewLabel, messagePreview, type MessageContent } from "@pear/shared";

import { attachmentSelect } from "./media-dto";
import { messageAuthorSelect, parseMessageContent } from "./message-dto";

export const chatMemberUserSelect = {
  id: true,
  username: true,
  displayName: true,
  name: true,
  image: true,
  bio: true,
  timezone: true,
  lastSeenAt: true,
} as const;

export const chatDetailInclude = {
  members: {
    include: { user: { select: chatMemberUserSelect } },
    orderBy: { joinedAt: "asc" },
  },
  messages: {
    where: { deletedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
    include: {
      author: { select: messageAuthorSelect },
      attachments: { where: { status: "READY" }, select: attachmentSelect },
    },
  },
  overrides: true,
} satisfies Prisma.ChatInclude;

export type ChatWithDetail = Prisma.ChatGetPayload<{ include: typeof chatDetailInclude }>;

export interface ChatMemberDto {
  userId: string;
  role: "OWNER" | "ADMIN" | "MEMBER";
  notificationLevel: "ALL" | "MENTIONS" | "MUTE";
  joinedAt: string;
  user: {
    id: string;
    username: string | null;
    displayName: string | null;
    name: string;
    image: string | null;
    bio: string | null;
    timezone: string;
    lastSeenAt: string | null;
  };
}

export interface ChatSummaryDto {
  id: string;
  type: "DM" | "GROUP" | "CHANNEL";
  name: string | null;
  displayName: string;
  topic: string | null;
  isPrivate: boolean;
  slowmode: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isMember: boolean;
  memberCount: number;
  members: ChatMemberDto[];
  lastMessage: {
    id: string;
    preview: string;
    authorId: string;
    authorName: string;
    createdAt: string;
    deleted: boolean;
  } | null;
  unreadCount: number;
  lastReadAt: string | null;
  lastReadMessageId: string | null;
}

export function memberDisplayName(user: {
  displayName: string | null;
  name: string;
  username: string | null;
}): string {
  return user.displayName ?? user.name ?? user.username ?? "Участник";
}

function lastMessagePreview(
  content: MessageContent,
  attachments: readonly { kind: "IMAGE" | "VIDEO" | "AUDIO" | "VOICE" | "FILE" }[],
): string {
  const text = messagePreview(content, 140);
  if (text) {
    return text;
  }

  if (content.some((node) => node.type === "mention")) {
    return "@упоминание";
  }

  return attachmentPreviewLabel(attachments) || "Вложение";
}

export function toChatMemberDto(member: ChatWithDetail["members"][number]): ChatMemberDto {
  return {
    userId: member.userId,
    role: member.role,
    notificationLevel: member.notificationLevel,
    joinedAt: member.joinedAt.toISOString(),
    user: {
      ...member.user,
      lastSeenAt: member.user.lastSeenAt?.toISOString() ?? null,
    },
  };
}

export function toChatSummary(
  chat: ChatWithDetail,
  options: {
    viewerId: string;
    isMember: boolean;
    readState?: { unreadCount: number; lastReadAt: Date | null } | null;
    membership?: { lastReadMessageId: string | null } | null;
  },
): ChatSummaryDto {
  const members = chat.members.map(toChatMemberDto);
  const other =
    chat.type === "DM" ? members.find((member) => member.userId !== options.viewerId) : null;
  const latest = chat.messages[0];

  return {
    id: chat.id,
    type: chat.type,
    name: chat.name,
    displayName:
      chat.type === "DM"
        ? other
          ? memberDisplayName(other.user)
          : "Личный чат"
        : (chat.name ?? "Без названия"),
    topic: chat.topic,
    isPrivate: chat.isPrivate,
    slowmode: chat.slowmode,
    archivedAt: chat.archivedAt?.toISOString() ?? null,
    createdAt: chat.createdAt.toISOString(),
    updatedAt: chat.updatedAt.toISOString(),
    isMember: options.isMember,
    memberCount: members.length,
    members,
    lastMessage: latest
      ? {
          id: latest.id,
          preview: latest.deletedAt
            ? "Сообщение удалено"
            : lastMessagePreview(
                parseMessageContent(latest.contentJson, latest.contentText),
                latest.attachments,
              ),
          authorId: latest.authorId,
          authorName: memberDisplayName(latest.author),
          createdAt: latest.createdAt.toISOString(),
          deleted: Boolean(latest.deletedAt),
        }
      : null,
    unreadCount: options.isMember ? (options.readState?.unreadCount ?? 0) : 0,
    lastReadAt: options.readState?.lastReadAt?.toISOString() ?? null,
    lastReadMessageId: options.membership?.lastReadMessageId ?? null,
  };
}
