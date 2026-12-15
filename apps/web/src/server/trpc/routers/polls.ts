import { TRPCError } from "@trpc/server";
import {
  hasPermission,
  isPollClosed,
  pollCloseInputSchema,
  pollVoteInputSchema,
  RealtimeEvent,
} from "@pear/shared";

import { chatRoom } from "@pear/shared";

import { loadChat, requireChatMembership } from "../../chat-access";
import { publishToRoom } from "../../events";
import { pollInclude, toPollDto, type PollWithOptions } from "../../poll-dto";
import { protectedProcedure, router } from "../trpc";

async function loadPoll(db: Parameters<typeof loadChat>[0], messageId: string) {
  const message = await db.message.findUnique({
    where: { id: messageId },
    select: {
      id: true,
      chatId: true,
      authorId: true,
      type: true,
      deletedAt: true,
      sentAt: true,
      poll: { include: pollInclude },
    },
  });

  if (!message || message.type !== "POLL" || !message.poll) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Опрос не найден" });
  }

  return { ...message, poll: message.poll };
}

function assertOpen(poll: PollWithOptions): void {
  const dto = toPollDto(poll);
  if (isPollClosed(dto)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Опрос уже завершён" });
  }
}

export const pollsRouter = router({
  vote: protectedProcedure.input(pollVoteInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const message = await loadPoll(ctx.db, input.messageId);

    if (message.deletedAt) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Сообщение удалено" });
    }
    if (!message.sentAt) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Опрос ещё не отправлен" });
    }

    const chat = await loadChat(ctx.db, message.chatId, ctx.membership.workspaceId);
    requireChatMembership(chat, userId);
    assertOpen(message.poll);

    if (!message.poll.multi && input.optionIds.length !== 1) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "В этом опросе можно выбрать только один вариант",
      });
    }

    const validOptionIds = new Set(message.poll.options.map((option) => option.id));
    if (input.optionIds.some((optionId) => !validOptionIds.has(optionId))) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Вариант не относится к опросу" });
    }

    const optionIds = [...new Set(input.optionIds)];

    await ctx.db.$transaction(async (tx) => {
      await tx.pollVote.deleteMany({
        where: { userId, optionId: { in: [...validOptionIds] } },
      });
      await tx.pollVote.createMany({
        data: optionIds.map((optionId) => ({ optionId, userId })),
        skipDuplicates: true,
      });
    });

    const poll = await ctx.db.poll.findUniqueOrThrow({
      where: { id: message.poll.id },
      include: pollInclude,
    });
    const dto = toPollDto(poll);

    await publishToRoom(chatRoom(message.chatId), RealtimeEvent.PollUpdated, {
      chatId: message.chatId,
      messageId: message.id,
      poll: dto,
    });

    return { poll: dto };
  }),

  close: protectedProcedure.input(pollCloseInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const message = await loadPoll(ctx.db, input.messageId);

    const chat = await loadChat(ctx.db, message.chatId, ctx.membership.workspaceId);
    requireChatMembership(chat, userId);

    if (message.authorId !== userId && !hasPermission(ctx.actor, "manage_messages")) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Нельзя завершить этот опрос" });
    }

    if (!message.poll.closedAt && !isPollClosed(toPollDto(message.poll))) {
      await ctx.db.poll.update({
        where: { id: message.poll.id },
        data: { closedAt: new Date() },
      });
    }

    const poll = await ctx.db.poll.findUniqueOrThrow({
      where: { id: message.poll.id },
      include: pollInclude,
    });
    const dto = toPollDto(poll);

    await publishToRoom(chatRoom(message.chatId), RealtimeEvent.PollUpdated, {
      chatId: message.chatId,
      messageId: message.id,
      poll: dto,
    });

    return { poll: dto };
  }),
});
