import { TRPCError } from "@trpc/server";
import { Prisma, type PrismaClient } from "@pear/db";
import {
  chatRoom,
  extractMessageMentions,
  hasPermission,
  messageContentToText,
  messageEditInputSchema,
  messageIdInputSchema,
  messageListInputSchema,
  messagePinInputSchema,
  messageSendInputSchema,
  RealtimeEvent,
  reactionToggleInputSchema,
  searchMessagesInputSchema,
  userRoom,
  type MessageContent,
} from "@pear/shared";

import { canReadChat, loadChat, requireChatMembership } from "../../chat-access";
import { publishToRoom } from "../../events";
import { messageInclude, toMessageDto, type MessageWithRelations } from "../../message-dto";
import { decodeMessageCursor, encodeMessageCursor } from "../cursor";
import { protectedProcedure, router } from "../trpc";

function assertCanSend(actor: Parameters<typeof hasPermission>[0]) {
  if (!hasPermission(actor, "send_messages")) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Нет права отправлять сообщения" });
  }
}

function assertCanModerate(
  actor: Parameters<typeof hasPermission>[0],
  authorId: string,
  userId: string,
) {
  return authorId === userId || hasPermission(actor, "manage_messages");
}

async function loadMessage(db: PrismaClient, messageId: string) {
  const message = await db.message.findUnique({
    where: { id: messageId },
    include: {
      ...messageInclude,
      chat: { select: { id: true, workspaceId: true, type: true, isPrivate: true } },
    },
  });

  if (!message) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Сообщение не найдено" });
  }

  return message;
}

async function validateMentions(input: {
  db: PrismaClient;
  workspaceId: string;
  chatMemberIds: Set<string>;
  actor: Parameters<typeof hasPermission>[0];
  content: MessageContent;
}) {
  const mentions = extractMessageMentions(input.content);
  const rows: {
    type: "USER" | "ROLE" | "EVERYONE" | "HERE";
    userId?: string;
    roleId?: string;
  }[] = [];

  const roleIds = mentions.flatMap((mention) => (mention.type === "ROLE" ? [mention.roleId] : []));

  const roles = roleIds.length
    ? await input.db.role.findMany({
        where: { id: { in: roleIds }, workspaceId: input.workspaceId },
        select: { id: true, isMentionable: true },
      })
    : [];

  const roleById = new Map(roles.map((role) => [role.id, role]));

  for (const mention of mentions) {
    if (mention.type === "USER") {
      if (!input.chatMemberIds.has(mention.userId)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Упомянутый пользователь не состоит в этом чате",
        });
      }
      rows.push({ type: "USER", userId: mention.userId });
      continue;
    }

    if (mention.type === "ROLE") {
      if (!hasPermission(input.actor, "mention_roles") && !input.actor.isOwner) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нет права упоминать роли" });
      }

      const role = roleById.get(mention.roleId);
      if (!role || !role.isMentionable) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Роль не найдена или не предназначена для упоминаний",
        });
      }

      rows.push({ type: "ROLE", roleId: mention.roleId });
      continue;
    }

    if (!hasPermission(input.actor, "mention_everyone") && !input.actor.isOwner) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Нет права упоминать всех" });
    }

    rows.push({ type: mention.type });
  }

  return rows;
}

function mentionCreateData(
  rows: readonly {
    type: "USER" | "ROLE" | "EVERYONE" | "HERE";
    userId?: string;
    roleId?: string;
  }[],
) {
  return rows.map((row) => ({
    type: row.type,
    userId: row.userId ?? null,
    roleId: row.roleId ?? null,
  }));
}

export const messagesRouter = router({
  list: protectedProcedure.input(messageListInputSchema).query(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const chat = await loadChat(ctx.db, input.chatId, ctx.membership.workspaceId);

    if (!canReadChat(chat, userId)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к этому чату" });
    }

    const cursor = decodeMessageCursor(input.cursor);

    const rows = await ctx.db.message.findMany({
      where: {
        chatId: chat.id,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      include: messageInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit + 1,
    });

    const hasMore = rows.length > input.limit;
    const page = hasMore ? rows.slice(0, input.limit) : rows;
    const oldest = page.at(-1);

    return {
      items: [...page].reverse().map((message) => toMessageDto(message, userId)),
      nextCursor: hasMore && oldest ? encodeMessageCursor(oldest) : null,
    };
  }),

  send: protectedProcedure.input(messageSendInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const chat = await loadChat(ctx.db, input.chatId, ctx.membership.workspaceId);
    requireChatMembership(chat, userId);
    assertCanSend(ctx.actor);

    const existing = await ctx.db.message.findUnique({
      where: { authorId_clientId: { authorId: userId, clientId: input.clientId } },
      include: messageInclude,
    });

    if (existing) {
      return toMessageDto(existing, userId);
    }

    if (chat.archivedAt) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Чат заархивирован" });
    }

    if (chat.slowmode > 0) {
      const lastOwn = await ctx.db.message.findFirst({
        where: { chatId: chat.id, authorId: userId, deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });

      if (lastOwn) {
        const elapsed = (Date.now() - lastOwn.createdAt.getTime()) / 1000;
        if (elapsed < chat.slowmode) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: `Медленный режим: подождите ${Math.ceil(chat.slowmode - elapsed)} с`,
          });
        }
      }
    }

    if (input.replyToId) {
      const target = await ctx.db.message.findFirst({
        where: { id: input.replyToId, chatId: chat.id },
        select: { id: true },
      });
      if (!target) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Сообщение для ответа не найдено" });
      }
    }

    if (input.attachmentIds.length > 0) {
      if (!hasPermission(ctx.actor, "attach_files")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нет права прикреплять файлы" });
      }

      const attachments = await ctx.db.attachment.findMany({
        where: {
          id: { in: input.attachmentIds },
          uploaderId: userId,
          messageId: null,
          status: "READY",
        },
        select: { id: true },
      });

      if (attachments.length !== input.attachmentIds.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Одно из вложений не готово или уже прикреплено к сообщению",
        });
      }
    }

    const contentText = messageContentToText(input.content);
    const mentionRows = await validateMentions({
      db: ctx.db,
      workspaceId: ctx.membership.workspaceId,
      chatMemberIds: new Set(chat.members.map((member) => member.userId)),
      actor: ctx.actor,
      content: input.content,
    });

    const recipients = chat.members
      .map((member) => member.userId)
      .filter((memberId) => memberId !== userId);

    const message = await ctx.db.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          chatId: chat.id,
          authorId: userId,
          type: "TEXT",
          contentJson: input.content as Prisma.InputJsonValue,
          contentText,
          clientId: input.clientId,
          replyToId: input.replyToId ?? null,
          sentAt: new Date(),
          attachments:
            input.attachmentIds.length > 0
              ? { connect: input.attachmentIds.map((id) => ({ id })) }
              : undefined,
          mentions: mentionRows.length > 0 ? { create: mentionCreateData(mentionRows) } : undefined,
        },
        include: messageInclude,
      });

      await tx.chat.update({ where: { id: chat.id }, data: {} });

      if (recipients.length > 0) {
        await tx.readState.createMany({
          data: recipients.map((recipientId) => ({ chatId: chat.id, userId: recipientId })),
          skipDuplicates: true,
        });
        await tx.readState.updateMany({
          where: { chatId: chat.id, userId: { in: recipients } },
          data: { unreadCount: { increment: 1 } },
        });
      }

      await tx.readState.upsert({
        where: { chatId_userId: { chatId: chat.id, userId } },
        create: { chatId: chat.id, userId, lastReadAt: created.createdAt, unreadCount: 0 },
        update: { lastReadAt: created.createdAt, unreadCount: 0 },
      });
      await tx.chatMember.update({
        where: { chatId_userId: { chatId: chat.id, userId } },
        data: { lastReadMessageId: created.id },
      });

      return created;
    });

    const dto = toMessageDto(message as MessageWithRelations, userId);

    await publishToRoom(chatRoom(chat.id), RealtimeEvent.MessageNew, dto);
    await Promise.all(
      chat.members.map((member) =>
        publishToRoom(userRoom(member.userId), RealtimeEvent.ChatUpdated, { chatId: chat.id }),
      ),
    );

    return dto;
  }),

  edit: protectedProcedure.input(messageEditInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const existing = await loadMessage(ctx.db, input.messageId);

    if (existing.chat.workspaceId !== ctx.membership.workspaceId) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Сообщение не найдено" });
    }

    requireChatMembership(
      await loadChat(ctx.db, existing.chatId, ctx.membership.workspaceId),
      userId,
    );

    if (existing.deletedAt) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Сообщение удалено" });
    }

    if (!assertCanModerate(ctx.actor, existing.authorId, userId)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Нельзя редактировать это сообщение" });
    }

    const chat = await loadChat(ctx.db, existing.chatId, ctx.membership.workspaceId);
    const contentText = messageContentToText(input.content);
    const mentionRows = await validateMentions({
      db: ctx.db,
      workspaceId: ctx.membership.workspaceId,
      chatMemberIds: new Set(chat.members.map((member) => member.userId)),
      actor: ctx.actor,
      content: input.content,
    });

    const message = await ctx.db.$transaction(async (tx) => {
      await tx.mention.deleteMany({ where: { messageId: existing.id } });
      const updated = await tx.message.update({
        where: { id: existing.id },
        data: {
          contentJson: input.content as Prisma.InputJsonValue,
          contentText,
          editedAt: new Date(),
          mentions: mentionRows.length > 0 ? { create: mentionCreateData(mentionRows) } : undefined,
        },
        include: messageInclude,
      });
      await tx.chat.update({ where: { id: existing.chatId }, data: {} });
      return updated;
    });

    const dto = toMessageDto(message as MessageWithRelations, userId);
    await publishToRoom(chatRoom(existing.chatId), RealtimeEvent.MessageUpdated, dto);

    return dto;
  }),

  delete: protectedProcedure.input(messageIdInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const existing = await loadMessage(ctx.db, input.messageId);

    if (existing.chat.workspaceId !== ctx.membership.workspaceId) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Сообщение не найдено" });
    }

    requireChatMembership(
      await loadChat(ctx.db, existing.chatId, ctx.membership.workspaceId),
      userId,
    );

    if (!existing.deletedAt && !assertCanModerate(ctx.actor, existing.authorId, userId)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Нельзя удалить это сообщение" });
    }

    const deletedAt = existing.deletedAt ?? new Date();
    if (!existing.deletedAt) {
      await ctx.db.message.update({
        where: { id: existing.id },
        data: { deletedAt, pinnedAt: null },
      });

      await publishToRoom(chatRoom(existing.chatId), RealtimeEvent.MessageDeleted, {
        chatId: existing.chatId,
        messageId: existing.id,
        deletedAt: deletedAt.toISOString(),
      });
    }

    return { messageId: existing.id, deletedAt: deletedAt.toISOString() };
  }),

  pin: protectedProcedure.input(messagePinInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const existing = await loadMessage(ctx.db, input.messageId);

    if (existing.chat.workspaceId !== ctx.membership.workspaceId) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Сообщение не найдено" });
    }

    requireChatMembership(
      await loadChat(ctx.db, existing.chatId, ctx.membership.workspaceId),
      userId,
    );

    if (!hasPermission(ctx.actor, "pin_messages")) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Нет права закреплять сообщения" });
    }

    if (existing.deletedAt) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Нельзя закрепить удалённое сообщение" });
    }

    const message = await ctx.db.message.update({
      where: { id: existing.id },
      data: { pinnedAt: input.pinned ? new Date() : null },
      include: messageInclude,
    });

    const dto = toMessageDto(message, userId);
    await publishToRoom(chatRoom(existing.chatId), RealtimeEvent.MessageUpdated, dto);

    return dto;
  }),

  react: protectedProcedure.input(reactionToggleInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const existing = await loadMessage(ctx.db, input.messageId);

    if (existing.chat.workspaceId !== ctx.membership.workspaceId) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Сообщение не найдено" });
    }

    requireChatMembership(
      await loadChat(ctx.db, existing.chatId, ctx.membership.workspaceId),
      userId,
    );

    if (existing.deletedAt) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Сообщение удалено" });
    }

    await ctx.db.$transaction(async (tx) => {
      const current = await tx.reaction.findUnique({
        where: {
          messageId_userId_emoji: {
            messageId: existing.id,
            userId,
            emoji: input.emoji,
          },
        },
      });

      if (current) {
        await tx.reaction.delete({
          where: {
            messageId_userId_emoji: {
              messageId: existing.id,
              userId,
              emoji: input.emoji,
            },
          },
        });
      } else {
        await tx.reaction.create({
          data: { messageId: existing.id, userId, emoji: input.emoji },
        });
      }
    });

    const reactions = await ctx.db.reaction.findMany({
      where: { messageId: existing.id },
      select: { emoji: true, userId: true },
    });

    const dto = toMessageDto({ ...existing, reactions } as MessageWithRelations, userId);

    await publishToRoom(chatRoom(existing.chatId), RealtimeEvent.MessageReaction, {
      chatId: existing.chatId,
      messageId: existing.id,
      reactions: dto.reactions,
      userId,
      emoji: input.emoji,
    });

    return { reactions: dto.reactions };
  }),

  search: protectedProcedure.input(searchMessagesInputSchema).query(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const workspaceId = ctx.membership.workspaceId;

    const memberChats = await ctx.db.chatMember.findMany({
      where: { userId, chat: { workspaceId } },
      select: { chatId: true },
    });
    const publicChannels = await ctx.db.chat.findMany({
      where: { workspaceId, type: "CHANNEL", isPrivate: false },
      select: { id: true },
    });

    const chatIds = [
      ...new Set([
        ...memberChats.map((chat) => chat.chatId),
        ...publicChannels.map((chat) => chat.id),
      ]),
    ];

    if (input.chatId && !chatIds.includes(input.chatId)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к этому чату" });
    }

    if (chatIds.length === 0) {
      return { items: [], nextCursor: null };
    }

    const cursor = decodeMessageCursor(input.cursor);
    const conditions: Prisma.Sql[] = [
      Prisma.sql`c."workspaceId" = ${workspaceId}`,
      Prisma.sql`m."deletedAt" IS NULL`,
      Prisma.sql`m."chatId" IN (${Prisma.join(chatIds)})`,
      Prisma.sql`to_tsvector('russian', m."contentText") @@ plainto_tsquery('russian', ${input.query})`,
    ];

    if (input.chatId) {
      conditions.push(Prisma.sql`m."chatId" = ${input.chatId}`);
    }
    if (input.authorId) {
      conditions.push(Prisma.sql`m."authorId" = ${input.authorId}`);
    }
    if (cursor) {
      conditions.push(Prisma.sql`(m."createdAt", m."id") < (${cursor.createdAt}, ${cursor.id})`);
    }

    const rows = await ctx.db.$queryRaw<{ id: string; chatId: string; createdAt: Date }[]>`
        SELECT m."id", m."chatId", m."createdAt"
        FROM "messages" m
        JOIN "chats" c ON c."id" = m."chatId"
        WHERE ${Prisma.join(conditions, " AND ")}
        ORDER BY m."createdAt" DESC, m."id" DESC
        LIMIT ${input.limit + 1}
      `;

    const hasMore = rows.length > input.limit;
    const page = hasMore ? rows.slice(0, input.limit) : rows;
    const ids = page.map((row) => row.id);

    const messages = await ctx.db.message.findMany({
      where: { id: { in: ids } },
      include: messageInclude,
    });
    const messageById = new Map(messages.map((message) => [message.id, message]));

    const chats = await ctx.db.chat.findMany({
      where: { id: { in: [...new Set(page.map((row) => row.chatId))] } },
      include: { members: { include: { user: true } } },
    });
    const chatById = new Map(chats.map((chat) => [chat.id, chat]));

    const items = page.flatMap((row) => {
      const message = messageById.get(row.id);
      const chat = chatById.get(row.chatId);
      if (!message || !chat) {
        return [];
      }

      return [
        {
          message: toMessageDto(message, userId),
          chat: {
            id: chat.id,
            type: chat.type,
            name: chat.name,
            displayName:
              chat.type === "DM"
                ? (chat.members.find((member) => member.userId !== userId)?.user.displayName ??
                  chat.members.find((member) => member.userId !== userId)?.user.name ??
                  "Личный чат")
                : (chat.name ?? "Без названия"),
          },
        },
      ];
    });

    const oldest = page.at(-1);

    return {
      items,
      nextCursor:
        hasMore && oldest
          ? encodeMessageCursor({ createdAt: oldest.createdAt, id: oldest.id })
          : null,
    };
  }),
});
