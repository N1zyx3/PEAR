import { TRPCError } from "@trpc/server";
import type { Prisma } from "@pear/db";
import {
  buildPushPayload,
  notificationIdInputSchema,
  notificationListInputSchema,
  notificationSettingsUpdateSchema,
  pushSubscribeInputSchema,
  pushUnsubscribeInputSchema,
  RealtimeEvent,
  userRoom,
  type NotificationLevelName,
  type NotificationSettingsDto,
} from "@pear/shared";

import { publishToRoom } from "../../events";
import { notificationInclude, toNotificationDto } from "../../notification-dto";
import { isPushConfigured, publicVapidKey, sendPushToTargets } from "../../push";
import { protectedProcedure, router } from "../trpc";

const MENTION_TYPES = ["MENTION", "ROLE_MENTION", "EVERYONE", "HERE"] as const;

export const notificationsRouter = router({
  list: protectedProcedure.input(notificationListInputSchema).query(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(input.unreadOnly ? { readAt: null } : {}),
      ...(input.onlyMentions ? { type: { in: [...MENTION_TYPES] } } : {}),
    };

    const rows = await ctx.db.notification.findMany({
      where,
      include: notificationInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit + 1,
      ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > input.limit;
    const page = hasMore ? rows.slice(0, input.limit) : rows;

    return {
      items: page.map((notification) => toNotificationDto(notification, userId)),
      nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
      unreadCount: await ctx.db.notification.count({ where: { userId, readAt: null } }),
    };
  }),

  unreadCount: protectedProcedure.query(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const [total, mentions] = await Promise.all([
      ctx.db.notification.count({ where: { userId, readAt: null } }),
      ctx.db.notification.count({
        where: { userId, readAt: null, type: { in: [...MENTION_TYPES] } },
      }),
    ]);

    return { total, mentions };
  }),

  markRead: protectedProcedure.input(notificationIdInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const readAt = new Date();
    const result = await ctx.db.notification.updateMany({
      where: { id: input.notificationId, userId, readAt: null },
      data: { readAt },
    });

    if (result.count > 0) {
      await publishToRoom(userRoom(userId), RealtimeEvent.NotificationRead, {
        notificationIds: [input.notificationId],
        readAt: readAt.toISOString(),
      });
    }

    return { read: result.count > 0, readAt: readAt.toISOString() };
  }),

  markAllRead: protectedProcedure.mutation(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const unread = await ctx.db.notification.findMany({
      where: { userId, readAt: null },
      select: { id: true },
      take: 500,
    });
    const readAt = new Date();

    if (unread.length > 0) {
      await ctx.db.notification.updateMany({
        where: { id: { in: unread.map((row) => row.id) } },
        data: { readAt },
      });
      await publishToRoom(userRoom(userId), RealtimeEvent.NotificationRead, {
        notificationIds: unread.map((row) => row.id),
        readAt: readAt.toISOString(),
      });
    }

    return { read: unread.length, readAt: readAt.toISOString() };
  }),

  settings: protectedProcedure.query(async ({ ctx }): Promise<NotificationSettingsDto> => {
    const userId = ctx.session.user.id;
    const [preference, subscriptions] = await Promise.all([
      ctx.db.notificationPreference.findUnique({ where: { userId } }),
      ctx.db.pushSubscription.count({ where: { userId } }),
    ]);

    return {
      level: (preference?.level ?? "ALL") as NotificationLevelName,
      pushEnabled: preference?.pushEnabled ?? true,
      dndEnabled: preference?.dndEnabled ?? false,
      dndStartMinute: preference?.dndStartMinute ?? null,
      dndEndMinute: preference?.dndEndMinute ?? null,
      // Extra fields consumed by the settings panel.
      pushConfigured: isPushConfigured(),
      pushSubscriptions: subscriptions,
      publicKey: publicVapidKey(),
    };
  }),

  updateSettings: protectedProcedure
    .input(notificationSettingsUpdateSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const preference = await ctx.db.notificationPreference.upsert({
        where: { userId },
        create: {
          userId,
          level: input.level ?? "ALL",
          pushEnabled: input.pushEnabled ?? true,
          dndEnabled: input.dndEnabled ?? false,
          dndStartMinute: input.dndStartMinute ?? null,
          dndEndMinute: input.dndEndMinute ?? null,
        },
        update: {
          ...(input.level !== undefined ? { level: input.level } : {}),
          ...(input.pushEnabled !== undefined ? { pushEnabled: input.pushEnabled } : {}),
          ...(input.dndEnabled !== undefined ? { dndEnabled: input.dndEnabled } : {}),
          ...(input.dndStartMinute !== undefined ? { dndStartMinute: input.dndStartMinute } : {}),
          ...(input.dndEndMinute !== undefined ? { dndEndMinute: input.dndEndMinute } : {}),
        },
      });

      return {
        level: preference.level,
        pushEnabled: preference.pushEnabled,
        dndEnabled: preference.dndEnabled,
        dndStartMinute: preference.dndStartMinute,
        dndEndMinute: preference.dndEndMinute,
      };
    }),

  subscribePush: protectedProcedure
    .input(pushSubscribeInputSchema)
    .mutation(async ({ ctx, input }) => {
      if (!isPushConfigured()) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Web Push не настроен на сервере",
        });
      }

      const userId = ctx.session.user.id;
      const subscription = await ctx.db.pushSubscription.upsert({
        where: { endpoint: input.endpoint },
        create: {
          userId,
          endpoint: input.endpoint,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          userAgent: input.userAgent ?? null,
        },
        update: {
          userId,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          userAgent: input.userAgent ?? null,
        },
      });

      return { id: subscription.id, endpoint: subscription.endpoint };
    }),

  unsubscribePush: protectedProcedure
    .input(pushUnsubscribeInputSchema)
    .mutation(async ({ ctx, input }) => {
      await ctx.db.pushSubscription.deleteMany({
        where: { endpoint: input.endpoint, userId: ctx.session.user.id },
      });
      return { removed: true };
    }),

  testPush: protectedProcedure.mutation(async ({ ctx }) => {
    if (!isPushConfigured()) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Web Push не настроен на сервере",
      });
    }

    const userId = ctx.session.user.id;
    const subscriptions = await ctx.db.pushSubscription.findMany({ where: { userId } });
    if (subscriptions.length === 0) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Нет активных подписок" });
    }

    const result = await sendPushToTargets(
      subscriptions,
      buildPushPayload({
        title: "Г.Р.У.Ш.А.",
        body: "Проверка канала оповещения прошла успешно.",
        notificationId: `test-${Date.now()}`,
      }),
    );

    if (result.expired.length > 0) {
      await ctx.db.pushSubscription.deleteMany({
        where: { endpoint: { in: result.expired } },
      });
    }

    return result;
  }),
});
