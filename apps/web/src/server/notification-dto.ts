import type { Prisma } from "@pear/db";
import type {
  NotificationChatDto,
  NotificationDto,
  NotificationMessageDto,
  NotificationTypeName,
} from "@pear/shared";

export const notificationActorSelect = {
  id: true,
  username: true,
  displayName: true,
  name: true,
  image: true,
} as const;

export const notificationInclude = {
  actor: { select: notificationActorSelect },
  chat: {
    select: {
      id: true,
      name: true,
      type: true,
      workspaceId: true,
      members: {
        select: {
          userId: true,
          user: { select: { displayName: true, name: true, username: true } },
        },
      },
    },
  },
  message: { select: { id: true, contentText: true, deletedAt: true } },
} satisfies Prisma.NotificationInclude;

export type NotificationWithRelations = Prisma.NotificationGetPayload<{
  include: typeof notificationInclude;
}>;

function chatDisplayName(chat: NotificationWithRelations["chat"], viewerId: string): string | null {
  if (!chat) {
    return null;
  }

  if (chat.type === "DM") {
    const other = chat.members.find((member) => member.userId !== viewerId);
    return other?.user.displayName ?? other?.user.name ?? other?.user.username ?? "Личный чат";
  }

  return chat.name ?? "Без названия";
}

function messagePreview(
  message: NotificationWithRelations["message"],
): NotificationMessageDto | null {
  if (!message) {
    return null;
  }

  const preview = message.deletedAt
    ? "Сообщение удалено"
    : message.contentText.trim().slice(0, 140) || "Вложение";

  return { id: message.id, preview, deleted: Boolean(message.deletedAt) };
}

function payloadObject(value: Prisma.JsonValue): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function toNotificationDto(
  notification: NotificationWithRelations,
  viewerId: string,
): NotificationDto {
  const chat: NotificationChatDto | null = notification.chat
    ? {
        id: notification.chat.id,
        name: notification.chat.name,
        type: notification.chat.type,
        displayName: chatDisplayName(notification.chat, viewerId) ?? "Без названия",
      }
    : null;

  return {
    id: notification.id,
    type: notification.type as NotificationTypeName,
    payload: payloadObject(notification.payload),
    readAt: notification.readAt?.toISOString() ?? null,
    createdAt: notification.createdAt.toISOString(),
    actor: notification.actor,
    chat,
    message: messagePreview(notification.message),
  };
}
