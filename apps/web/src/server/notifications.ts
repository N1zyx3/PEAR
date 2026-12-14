import type { PrismaClient } from "@pear/db";
import {
  decideNotification,
  RealtimeEvent,
  resolveNotificationType,
  userRoom,
  type NotificationTypeName,
} from "@pear/shared";

import { getOnlineUserIds, publishToRoom } from "./events";
import { notificationInclude, toNotificationDto } from "./notification-dto";

export interface FanOutMention {
  type: "USER" | "ROLE" | "EVERYONE" | "HERE";
  userId: string | null;
  roleId: string | null;
}

export interface FanOutInput {
  db: PrismaClient;
  workspaceId: string;
  message: {
    id: string;
    chatId: string;
    authorId: string;
    replyToId: string | null;
    replyToAuthorId: string | null;
    contentText: string;
  };
  chatType: "DM" | "GROUP" | "CHANNEL";
  mentions: readonly FanOutMention[];
}

/**
 * Creates one in-app notification per eligible chat member and publishes it
 * to their personal room. Must run after the message transaction commits.
 *
 * Rules:
 *  - the author is never notified about their own message;
 *  - chat-level MUTE wins over the account default;
 *  - account-level MENTIONS keeps mentions, replies and DMs only;
 *  - `@here` is limited to users currently present in Redis;
 *  - direct and role mentions collapse into the strongest single type.
 */
export async function fanOutMessageNotifications(input: FanOutInput): Promise<number> {
  const { db, message } = input;
  const members = await db.chatMember.findMany({
    where: { chatId: message.chatId },
    select: { userId: true, notificationLevel: true },
  });

  const recipientIds = members.map((member) => member.userId);
  if (recipientIds.length === 0) {
    return 0;
  }

  const directMentionIds = new Set(
    input.mentions.flatMap((mention) =>
      mention.type === "USER" && mention.userId ? [mention.userId] : [],
    ),
  );
  const roleIds = [
    ...new Set(
      input.mentions.flatMap((mention) =>
        mention.type === "ROLE" && mention.roleId ? [mention.roleId] : [],
      ),
    ),
  ];
  const everyone = input.mentions.some((mention) => mention.type === "EVERYONE");
  const here = input.mentions.some((mention) => mention.type === "HERE");

  const [preferences, roleMembers, online] = await Promise.all([
    db.notificationPreference.findMany({
      where: { userId: { in: recipientIds } },
      select: { userId: true, level: true },
    }),
    roleIds.length
      ? db.memberRole.findMany({
          where: {
            roleId: { in: roleIds },
            membership: { workspaceId: input.workspaceId },
          },
          select: { roleId: true, membership: { select: { userId: true } } },
        })
      : Promise.resolve([]),
    here ? getOnlineUserIds(input.workspaceId) : Promise.resolve(null),
  ]);

  const prefByUser = new Map(preferences.map((pref) => [pref.userId, pref.level]));
  const roleHolderIds = new Set(roleMembers.map(({ membership }) => membership.userId));

  const rows: {
    userId: string;
    type: NotificationTypeName;
    payload: PrismaJsonPayload;
  }[] = [];

  for (const member of members) {
    if (member.userId === message.authorId) {
      continue;
    }

    const direct = directMentionIds.has(member.userId);
    const roleHolder = roleHolderIds.has(member.userId);
    const reply = Boolean(message.replyToId) && message.replyToAuthorId === member.userId;

    // @here targets only members who are online right now, unless they were
    // addressed individually or through a role/reply.
    if (here && online && !online.has(member.userId) && !direct && !roleHolder && !reply) {
      continue;
    }

    const type = resolveNotificationType({
      directMention: direct,
      roleMention: roleHolder,
      everyone,
      here,
      reply,
      directMessage: input.chatType === "DM",
    });

    if (!type) {
      continue;
    }

    const decision = decideNotification({
      type,
      chatLevel: member.notificationLevel,
      accountLevel: prefByUser.get(member.userId) ?? "ALL",
    });

    if (!decision.create) {
      continue;
    }

    rows.push({
      userId: member.userId,
      type,
      payload: {
        preview: message.contentText.trim().slice(0, 180),
        reason: decision.reason,
      },
    });
  }

  if (rows.length === 0) {
    return 0;
  }

  await db.notification.createMany({
    data: rows.map((row) => ({
      userId: row.userId,
      messageId: message.id,
      chatId: message.chatId,
      actorId: message.authorId,
      type: row.type,
      payload: row.payload,
    })),
    skipDuplicates: true,
  });

  const created = await db.notification.findMany({
    where: {
      messageId: message.id,
      userId: { in: rows.map((row) => row.userId) },
      readAt: null,
    },
    include: notificationInclude,
  });

  await Promise.all(
    created.map((notification) =>
      publishToRoom(userRoom(notification.userId), RealtimeEvent.NotificationNew, {
        notification: toNotificationDto(notification, notification.userId),
      }),
    ),
  );

  return created.length;
}

type PrismaJsonPayload = {
  preview: string;
  reason: "allowed" | "muted" | "level" | "ambient";
};
