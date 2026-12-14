import { TRPCError } from "@trpc/server";
import {
  reminderCreateInputSchema,
  reminderIdInputSchema,
  reminderListInputSchema,
} from "@pear/shared";

import { canReadChat, loadChat } from "../../chat-access";
import { protectedProcedure, router } from "../trpc";

const MAX_REMINDER_HORIZON_MS = 366 * 24 * 60 * 60 * 1000;

export const remindersRouter = router({
  create: protectedProcedure.input(reminderCreateInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const remindAt = new Date(input.remindAt);
    const now = Date.now();

    if (remindAt.getTime() <= now) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Время напоминания уже прошло" });
    }

    if (remindAt.getTime() > now + MAX_REMINDER_HORIZON_MS) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Напоминание слишком далеко в будущем" });
    }

    let chatId: string | null = null;
    if (input.messageId) {
      const message = await ctx.db.message.findUnique({
        where: { id: input.messageId },
        select: { id: true, chatId: true, chat: { select: { workspaceId: true } } },
      });

      if (!message || message.chat.workspaceId !== ctx.membership.workspaceId) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Сообщение не найдено" });
      }

      const chat = await loadChat(ctx.db, message.chatId, ctx.membership.workspaceId);
      if (!canReadChat(chat, userId)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к сообщению" });
      }

      chatId = message.chatId;
    }

    const reminder = await ctx.db.reminder.create({
      data: {
        userId,
        messageId: input.messageId ?? null,
        remindAt,
        note: input.note?.trim() || null,
      },
    });

    return {
      id: reminder.id,
      messageId: reminder.messageId,
      chatId,
      remindAt: reminder.remindAt.toISOString(),
      note: reminder.note,
      status: reminder.status,
    };
  }),

  list: protectedProcedure.input(reminderListInputSchema).query(async ({ ctx, input }) => {
    const reminders = await ctx.db.reminder.findMany({
      where: {
        userId: ctx.session.user.id,
        ...(input.includeSent ? {} : { status: "PENDING" }),
      },
      include: {
        message: {
          select: {
            id: true,
            chatId: true,
            contentText: true,
            deletedAt: true,
            chat: { select: { id: true, name: true, type: true } },
          },
        },
      },
      orderBy: { remindAt: "asc" },
      take: input.limit,
    });

    return reminders.map((reminder) => ({
      id: reminder.id,
      messageId: reminder.messageId,
      chatId: reminder.message?.chatId ?? null,
      chatName: reminder.message?.chat.name ?? null,
      chatType: reminder.message?.chat.type ?? null,
      preview: reminder.message?.deletedAt
        ? "Сообщение удалено"
        : (reminder.message?.contentText.trim().slice(0, 140) ?? null),
      remindAt: reminder.remindAt.toISOString(),
      note: reminder.note,
      status: reminder.status,
    }));
  }),

  cancel: protectedProcedure.input(reminderIdInputSchema).mutation(async ({ ctx, input }) => {
    const reminder = await ctx.db.reminder.findFirst({
      where: { id: input.reminderId, userId: ctx.session.user.id },
    });

    if (!reminder) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Напоминание не найдено" });
    }

    if (reminder.status !== "PENDING") {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Напоминание уже обработано" });
    }

    await ctx.db.reminder.update({
      where: { id: reminder.id },
      data: { status: "CANCELLED" },
    });

    return { cancelled: true };
  }),
});
