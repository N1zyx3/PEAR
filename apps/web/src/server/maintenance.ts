import type { PrismaClient } from "@pear/db";
import {
  buildPushPayload,
  chatRoom,
  isDndActive,
  RealtimeEvent,
  userRoom,
  type NotificationTypeName,
} from "@pear/shared";

import { isUserOnline, publishToRoom } from "./events";
import { processPendingLinkPreviews } from "./link-previews";
import { messageInclude, toMessageDto, type MessageWithRelations } from "./message-dto";
import { notificationInclude, toNotificationDto } from "./notification-dto";
import { fanOutMessageNotifications } from "./notifications";
import { isPushConfigured, sendPushToTargets } from "./push";

export interface MaintenanceResult {
  scheduled: number;
  reminders: number;
  linkPreviews: number;
  push: { sent: number; skipped: number; expired: number };
}

const BATCH = 25;

/**
 * Delivers roles of scheduled messages, due reminders and pending pushes.
 * Called by `apps/worker` through a secret-protected endpoint. Every step is
 * idempotent: guards on `sentAt`/`status`/`pushedAt` make concurrent workers
 * safe, and a crash simply retries on the next tick.
 */
export async function runMaintenance(db: PrismaClient): Promise<MaintenanceResult> {
  const [scheduled, reminders, linkPreviews] = await Promise.all([
    processScheduledMessages(db),
    processDueReminders(db),
    processPendingLinkPreviews(db),
  ]);
  const push = await deliverPendingPush(db);

  return { scheduled, reminders, linkPreviews, push };
}

async function processScheduledMessages(db: PrismaClient): Promise<number> {
  const now = new Date();
  const due = await db.message.findMany({
    where: { sentAt: null, deletedAt: null, scheduledFor: { lte: now } },
    include: {
      ...messageInclude,
      mentions: { select: { type: true, userId: true, roleId: true } },
      chat: {
        select: {
          id: true,
          type: true,
          workspaceId: true,
          members: { select: { userId: true } },
        },
      },
    },
    orderBy: { scheduledFor: "asc" },
    take: BATCH,
  });

  let delivered = 0;

  for (const message of due) {
    const sentAt = new Date();
    const recipients = message.chat.members
      .map((member) => member.userId)
      .filter((userId) => userId !== message.authorId);

    const claimed = await db.$transaction(async (tx) => {
      const result = await tx.message.updateMany({
        where: { id: message.id, sentAt: null, deletedAt: null },
        data: { sentAt },
      });

      if (result.count === 0) {
        return false;
      }

      await tx.chat.update({ where: { id: message.chatId }, data: {} });

      if (recipients.length > 0) {
        await tx.readState.createMany({
          data: recipients.map((userId) => ({ chatId: message.chatId, userId })),
          skipDuplicates: true,
        });
        await tx.readState.updateMany({
          where: { chatId: message.chatId, userId: { in: recipients } },
          data: { unreadCount: { increment: 1 } },
        });
      }

      await tx.readState.upsert({
        where: {
          chatId_userId: { chatId: message.chatId, userId: message.authorId },
        },
        create: {
          chatId: message.chatId,
          userId: message.authorId,
          lastReadAt: sentAt,
          unreadCount: 0,
        },
        update: { lastReadAt: sentAt, unreadCount: 0 },
      });
      await tx.chatMember.update({
        where: {
          chatId_userId: { chatId: message.chatId, userId: message.authorId },
        },
        data: { lastReadMessageId: message.id },
      });

      return true;
    });

    if (!claimed) {
      continue;
    }

    const dto = toMessageDto({ ...message, sentAt } as MessageWithRelations, message.authorId);

    await publishToRoom(chatRoom(message.chatId), RealtimeEvent.MessageNew, dto);
    await Promise.all(
      message.chat.members.map((member) =>
        publishToRoom(userRoom(member.userId), RealtimeEvent.ChatUpdated, {
          chatId: message.chatId,
        }),
      ),
    );

    await fanOutMessageNotifications({
      db,
      workspaceId: message.chat.workspaceId ?? "",
      message: {
        id: message.id,
        chatId: message.chatId,
        authorId: message.authorId,
        replyToId: message.replyToId,
        replyToAuthorId: message.replyTo?.authorId ?? null,
        contentText: message.contentText,
      },
      chatType: message.chat.type,
      mentions: message.mentions,
    });

    delivered += 1;
  }

  return delivered;
}

async function processDueReminders(db: PrismaClient): Promise<number> {
  const now = new Date();
  const due = await db.reminder.findMany({
    where: { status: "PENDING", remindAt: { lte: now } },
    include: {
      message: { select: { id: true, chatId: true, contentText: true } },
    },
    orderBy: { remindAt: "asc" },
    take: BATCH,
  });

  let delivered = 0;

  for (const reminder of due) {
    const sentAt = new Date();
    const claimed = await db.reminder.updateMany({
      where: { id: reminder.id, status: "PENDING" },
      data: { status: "SENT", sentAt },
    });

    if (claimed.count === 0) {
      continue;
    }

    const payload = {
      reminderId: reminder.id,
      note: reminder.note,
      preview: reminder.message?.contentText.trim().slice(0, 180) ?? null,
    };

    const existing = reminder.messageId
      ? await db.notification.findUnique({
          where: {
            userId_messageId: { userId: reminder.userId, messageId: reminder.messageId },
          },
        })
      : null;

    const notification = existing
      ? await db.notification.update({
          where: { id: existing.id },
          data: { type: "SYSTEM", payload, readAt: null, pushedAt: null },
          include: notificationInclude,
        })
      : reminder.messageId
        ? await db.notification.create({
            data: {
              userId: reminder.userId,
              messageId: reminder.messageId,
              chatId: reminder.message?.chatId ?? null,
              type: "SYSTEM",
              payload,
            },
            include: notificationInclude,
          })
        : null;

    if (notification) {
      await publishToRoom(userRoom(reminder.userId), RealtimeEvent.NotificationNew, {
        notification: toNotificationDto(notification, reminder.userId),
      });
    }

    await publishToRoom(userRoom(reminder.userId), RealtimeEvent.ReminderFired, {
      reminderId: reminder.id,
      messageId: reminder.messageId,
      chatId: reminder.message?.chatId ?? null,
      note: reminder.note,
      remindAt: reminder.remindAt.toISOString(),
    });

    delivered += 1;
  }

  return delivered;
}

const PUSH_TITLES: Record<NotificationTypeName, (actor: string) => string> = {
  MENTION: (actor) => `${actor}: упоминание`,
  ROLE_MENTION: (actor) => `${actor} упомянул роль`,
  EVERYONE: (actor) => `${actor} упомянул всех`,
  HERE: (actor) => `${actor} зовёт онлайн`,
  REPLY: (actor) => `${actor} ответил вам`,
  DM: (actor) => `Сообщение от ${actor}`,
  SYSTEM: () => "Напоминание",
};

async function deliverPendingPush(db: PrismaClient): Promise<MaintenanceResult["push"]> {
  if (!isPushConfigured()) {
    return { sent: 0, skipped: 0, expired: 0 };
  }

  const now = new Date();
  const pending = await db.notification.findMany({
    where: { pushedAt: null, readAt: null },
    include: notificationInclude,
    orderBy: { createdAt: "asc" },
    take: BATCH,
  });

  if (pending.length === 0) {
    return { sent: 0, skipped: 0, expired: 0 };
  }

  const userIds = [...new Set(pending.map((notification) => notification.userId))];
  const [users, preferences] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, timezone: true } }),
    db.notificationPreference.findMany({ where: { userId: { in: userIds } } }),
  ]);
  const timezoneByUser = new Map(users.map((user) => [user.id, user.timezone]));
  const prefByUser = new Map(preferences.map((pref) => [pref.userId, pref]));

  let sent = 0;
  let skipped = 0;
  let expired = 0;

  for (const notification of pending) {
    const pref = prefByUser.get(notification.userId);
    const timezone = timezoneByUser.get(notification.userId) ?? "UTC";
    const dnd = pref
      ? isDndActive({
          enabled: pref.dndEnabled,
          startMinute: pref.dndStartMinute,
          endMinute: pref.dndEndMinute,
          timezone,
          now,
        })
      : false;
    const pushEnabled = pref?.pushEnabled ?? true;

    if (!pushEnabled || dnd) {
      await db.notification.update({
        where: { id: notification.id },
        data: { pushedAt: now },
      });
      skipped += 1;
      continue;
    }

    // If the recipient already has the app open, the in-app notification is
    // enough; avoid buzzing their other devices.
    const workspaceId = notification.chat?.workspaceId;
    if (workspaceId && (await isUserOnline(workspaceId, notification.userId))) {
      await db.notification.update({
        where: { id: notification.id },
        data: { pushedAt: now },
      });
      skipped += 1;
      continue;
    }

    const subscriptions = await db.pushSubscription.findMany({
      where: { userId: notification.userId },
    });

    if (subscriptions.length === 0) {
      await db.notification.update({
        where: { id: notification.id },
        data: { pushedAt: now },
      });
      skipped += 1;
      continue;
    }

    const actorName =
      notification.actor?.displayName ??
      notification.actor?.name ??
      notification.actor?.username ??
      "Г.Р.У.Ш.А.";
    const preview =
      (typeof notification.payload === "object" &&
      notification.payload &&
      "preview" in notification.payload &&
      typeof (notification.payload as { preview?: unknown }).preview === "string"
        ? (notification.payload as { preview: string }).preview
        : null) ??
      notification.message?.contentText ??
      "";

    const result = await sendPushToTargets(
      subscriptions,
      buildPushPayload({
        title: PUSH_TITLES[notification.type as NotificationTypeName](actorName),
        body: preview || "Новое уведомление",
        chatId: notification.chatId,
        messageId: notification.messageId,
        notificationId: notification.id,
      }),
    );

    sent += result.sent;
    expired += result.expired.length;

    if (result.expired.length > 0) {
      await db.pushSubscription.deleteMany({ where: { endpoint: { in: result.expired } } });
    }
    if (result.sent > 0) {
      await db.pushSubscription.updateMany({
        where: { endpoint: { in: subscriptions.map((sub) => sub.endpoint) } },
        data: { lastUsedAt: now },
      });
    }

    await db.notification.update({
      where: { id: notification.id },
      data: { pushedAt: now },
    });
  }

  return { sent, skipped, expired };
}
