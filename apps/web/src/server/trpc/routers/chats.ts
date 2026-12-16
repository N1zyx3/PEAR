import { TRPCError } from "@trpc/server";
import type { PrismaClient } from "@pear/db";
import {
  chatCreateInputSchema,
  chatListInputSchema,
  chatMarkReadInputSchema,
  chatMemberInputSchema,
  chatNotificationLevelInputSchema,
  chatOpenDmInputSchema,
  chatRoom,
  chatUpdateInputSchema,
  directMessageKey,
  hasPermission,
  RealtimeEvent,
  userRoom,
} from "@pear/shared";
import { z } from "zod";

import { AuditAction, writeAudit } from "../../audit";
import {
  chatDetailInclude,
  toChatSummary,
  type ChatSummaryDto,
  type ChatWithDetail,
} from "../../chat-dto";
import { channelPermissions } from "../../chat-access";
import { publishToRoom } from "../../events";
import { messageAuthorSelect } from "../../message-dto";
import { protectedProcedure, router } from "../trpc";

async function findChat(
  db: PrismaClient,
  chatId: string,
  workspaceId: string,
): Promise<ChatWithDetail> {
  const chat = await db.chat.findFirst({
    where: { id: chatId, workspaceId },
    include: chatDetailInclude,
  });

  if (!chat) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Чат не найден" });
  }

  return chat;
}

/** Public channels are readable by every workspace member; everything else needs membership. */
function canReadChat(chat: ChatWithDetail, userId: string): boolean {
  if (chat.members.some((member) => member.userId === userId)) {
    return true;
  }

  return chat.type === "CHANNEL" && !chat.isPrivate;
}

function chatUserIds(chat: ChatWithDetail): string[] {
  return chat.members.map((member) => member.userId);
}

async function publishChatUpdated(chat: ChatWithDetail): Promise<void> {
  await Promise.all(
    chatUserIds(chat).map((userId) =>
      publishToRoom(userRoom(userId), RealtimeEvent.ChatUpdated, { chatId: chat.id }),
    ),
  );
}

export const chatsRouter = router({
  list: protectedProcedure.input(chatListInputSchema).query(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const workspaceId = ctx.membership.workspaceId;

    const memberships = await ctx.db.chatMember.findMany({
      where: { userId, chat: { workspaceId, archivedAt: null } },
      include: { chat: { include: chatDetailInclude } },
    });

    const publicChannels = await ctx.db.chat.findMany({
      where: {
        workspaceId,
        type: "CHANNEL",
        isPrivate: false,
        archivedAt: null,
        members: { none: { userId } },
      },
      include: chatDetailInclude,
      take: input.limit,
    });

    const chatIds = [
      ...memberships.map(({ chatId }) => chatId),
      ...publicChannels.map((chat) => chat.id),
    ];

    const readStates = await ctx.db.readState.findMany({
      where: { userId, chatId: { in: chatIds } },
    });
    const readStateByChat = new Map(readStates.map((state) => [state.chatId, state]));

    const items: ChatSummaryDto[] = [
      ...memberships.map((membership) =>
        toChatSummary(membership.chat, {
          viewerId: userId,
          isMember: true,
          readState: readStateByChat.get(membership.chatId),
          membership,
        }),
      ),
      ...publicChannels.map((chat) => toChatSummary(chat, { viewerId: userId, isMember: false })),
    ];

    items.sort((a, b) => {
      const aTime = a.lastMessage?.createdAt ?? a.updatedAt;
      const bTime = b.lastMessage?.createdAt ?? b.updatedAt;
      return bTime.localeCompare(aTime);
    });

    return items.slice(0, input.limit);
  }),

  get: protectedProcedure.input(z.object({ chatId: z.uuid() })).query(async ({ ctx, input }) => {
    const chat = await findChat(ctx.db, input.chatId, ctx.membership.workspaceId);
    const userId = ctx.session.user.id;

    if (!canReadChat(chat, userId)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к этому чату" });
    }

    const membership = chat.members.find((member) => member.userId === userId) ?? null;
    const [readState, pinned, roles] = await Promise.all([
      membership
        ? ctx.db.readState.findUnique({
            where: { chatId_userId: { chatId: chat.id, userId } },
          })
        : null,
      ctx.db.message.findMany({
        where: { chatId: chat.id, pinnedAt: { not: null }, deletedAt: null },
        orderBy: { pinnedAt: "desc" },
        take: 20,
        select: {
          id: true,
          contentText: true,
          pinnedAt: true,
          type: true,
          author: { select: messageAuthorSelect },
        },
      }),
      ctx.db.role.findMany({
        where: { workspaceId: ctx.membership.workspaceId },
        select: { id: true, name: true, color: true, isMentionable: true },
        orderBy: { position: "desc" },
      }),
    ]);

    const manager = membership?.role === "OWNER" || membership?.role === "ADMIN";
    const effective = channelPermissions(
      ctx.actor,
      ctx.membership.roles.map(({ role }) => role.id),
      chat,
    );
    const workspaceManager = ctx.actor.isOwner || effective.has("manage_channels");

    return {
      chat: toChatSummary(chat, {
        viewerId: userId,
        isMember: Boolean(membership),
        readState,
        membership,
      }),
      permissions: {
        canSend: Boolean(membership) && effective.has("send_messages"),
        canAttach: Boolean(membership) && effective.has("attach_files"),
        canManage: chat.type !== "DM" && (manager || workspaceManager),
        canPin: effective.has("pin_messages"),
        canManageMessages: effective.has("manage_messages"),
      },
      notificationLevel: membership?.notificationLevel ?? null,
      pinned: pinned.map((message) => ({
        id: message.id,
        preview: message.contentText.slice(0, 140),
        type: message.type,
        authorName: message.author.displayName ?? message.author.name ?? "Участник",
        pinnedAt: message.pinnedAt?.toISOString() ?? null,
      })),
      roles,
    };
  }),

  create: protectedProcedure.input(chatCreateInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const workspaceId = ctx.membership.workspaceId;

    if (input.type === "CHANNEL" && !hasPermission(ctx.actor, "manage_channels")) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Для создания канала нужно право manage_channels",
      });
    }

    if (input.type === "GROUP" && !hasPermission(ctx.actor, "send_messages")) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Для создания группы нужно право send_messages",
      });
    }

    const memberIds = [...new Set([userId, ...input.memberIds])];
    const memberships = await ctx.db.membership.findMany({
      where: { workspaceId, userId: { in: memberIds } },
      select: { userId: true },
    });

    if (memberships.length !== memberIds.length) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Один из участников не состоит в рабочем пространстве",
      });
    }

    const chat = await ctx.db.$transaction(async (tx) => {
      const created = await tx.chat.create({
        data: {
          workspaceId,
          type: input.type,
          name: input.name,
          topic: input.topic ?? null,
          isPrivate: input.isPrivate,
          members: {
            create: memberIds.map((memberId) => ({
              userId: memberId,
              role: memberId === userId ? "OWNER" : "MEMBER",
            })),
          },
          readStates: {
            create: memberIds.map((memberId) => ({ userId: memberId })),
          },
        },
        include: chatDetailInclude,
      });

      await writeAudit(tx, {
        actorId: userId,
        action: AuditAction.ChatCreated,
        targetType: "chat",
        targetId: created.id,
        metadata: { type: created.type, name: created.name },
        ip: ctx.ip,
      });

      return created;
    });

    await publishChatUpdated(chat);

    return toChatSummary(chat, { viewerId: userId, isMember: true });
  }),

  openDm: protectedProcedure.input(chatOpenDmInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const workspaceId = ctx.membership.workspaceId;

    if (input.userId === userId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Нельзя открыть чат с собой" });
    }

    const target = await ctx.db.membership.findFirst({
      where: { workspaceId, userId: input.userId },
      select: { userId: true },
    });

    if (!target) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Участник не найден" });
    }

    const dmKey = directMessageKey(userId, input.userId);
    const existing = await ctx.db.chat.findUnique({
      where: { dmKey },
      include: chatDetailInclude,
    });

    if (existing) {
      return toChatSummary(existing, { viewerId: userId, isMember: true });
    }

    try {
      const chat = await ctx.db.chat.create({
        data: {
          workspaceId,
          type: "DM",
          isPrivate: true,
          dmKey,
          members: {
            create: [
              { userId, role: "MEMBER" },
              { userId: input.userId, role: "MEMBER" },
            ],
          },
          readStates: { create: [{ userId }, { userId: input.userId }] },
        },
        include: chatDetailInclude,
      });

      await publishChatUpdated(chat);

      return toChatSummary(chat, { viewerId: userId, isMember: true });
    } catch {
      // Two clients may race to open the same DM; dmKey uniqueness keeps one row.
      const chat = await ctx.db.chat.findUniqueOrThrow({
        where: { dmKey },
        include: chatDetailInclude,
      });
      return toChatSummary(chat, { viewerId: userId, isMember: true });
    }
  }),

  update: protectedProcedure.input(chatUpdateInputSchema).mutation(async ({ ctx, input }) => {
    const chat = await findChat(ctx.db, input.chatId, ctx.membership.workspaceId);
    const membership = chat.members.find((member) => member.userId === ctx.session.user.id);
    const manager =
      membership?.role === "OWNER" ||
      membership?.role === "ADMIN" ||
      ctx.actor.isOwner ||
      hasPermission(ctx.actor, "manage_channels");

    if (chat.type === "DM") {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Личный чат нельзя изменить" });
    }

    if (!manager) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Недостаточно прав" });
    }

    const updated = await ctx.db.$transaction(async (tx) => {
      const result = await tx.chat.update({
        where: { id: chat.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.topic !== undefined ? { topic: input.topic } : {}),
          ...(input.slowmode !== undefined ? { slowmode: input.slowmode } : {}),
          ...(input.isPrivate !== undefined ? { isPrivate: input.isPrivate } : {}),
        },
        include: chatDetailInclude,
      });

      await writeAudit(tx, {
        actorId: ctx.session.user.id,
        action: AuditAction.ChatUpdated,
        targetType: "chat",
        targetId: chat.id,
        metadata: { fields: Object.keys(input).filter((key) => key !== "chatId") },
        ip: ctx.ip,
      });

      return result;
    });

    await publishChatUpdated(updated);

    return toChatSummary(updated, { viewerId: ctx.session.user.id, isMember: true });
  }),

  addMember: protectedProcedure.input(chatMemberInputSchema).mutation(async ({ ctx, input }) => {
    const chat = await findChat(ctx.db, input.chatId, ctx.membership.workspaceId);
    const membership = chat.members.find((member) => member.userId === ctx.session.user.id);
    const manager =
      membership?.role === "OWNER" ||
      membership?.role === "ADMIN" ||
      ctx.actor.isOwner ||
      hasPermission(ctx.actor, "manage_channels");

    if (chat.type === "DM") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "В личный чат нельзя добавить участника",
      });
    }

    if (!manager) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Недостаточно прав" });
    }

    const target = await ctx.db.membership.findFirst({
      where: { workspaceId: ctx.membership.workspaceId, userId: input.userId },
      select: { userId: true },
    });

    if (!target) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Участник не найден" });
    }

    await ctx.db.$transaction(async (tx) => {
      await tx.chatMember.upsert({
        where: { chatId_userId: { chatId: chat.id, userId: input.userId } },
        create: { chatId: chat.id, userId: input.userId },
        update: {},
      });
      await tx.readState.upsert({
        where: { chatId_userId: { chatId: chat.id, userId: input.userId } },
        create: { chatId: chat.id, userId: input.userId },
        update: {},
      });
      await writeAudit(tx, {
        actorId: ctx.session.user.id,
        action: AuditAction.ChatMemberAdded,
        targetType: "chat",
        targetId: chat.id,
        metadata: { userId: input.userId },
        ip: ctx.ip,
      });
    });

    await publishChatUpdated(chat);
    await publishToRoom(userRoom(input.userId), RealtimeEvent.ChatUpdated, { chatId: chat.id });

    return { added: true };
  }),

  removeMember: protectedProcedure.input(chatMemberInputSchema).mutation(async ({ ctx, input }) => {
    const chat = await findChat(ctx.db, input.chatId, ctx.membership.workspaceId);
    const membership = chat.members.find((member) => member.userId === ctx.session.user.id);
    const manager =
      membership?.role === "OWNER" ||
      membership?.role === "ADMIN" ||
      ctx.actor.isOwner ||
      hasPermission(ctx.actor, "manage_channels");

    if (chat.type === "DM") {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Из личного чата нельзя исключить" });
    }

    if (!manager) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Недостаточно прав" });
    }

    const target = chat.members.find((member) => member.userId === input.userId);
    if (!target) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Участник не найден" });
    }

    if (target.role === "OWNER") {
      throw new TRPCError({ code: "FORBIDDEN", message: "Владельца чата нельзя исключить" });
    }

    await ctx.db.$transaction(async (tx) => {
      await tx.chatMember.delete({
        where: { chatId_userId: { chatId: chat.id, userId: input.userId } },
      });
      await writeAudit(tx, {
        actorId: ctx.session.user.id,
        action: AuditAction.ChatMemberRemoved,
        targetType: "chat",
        targetId: chat.id,
        metadata: { userId: input.userId },
        ip: ctx.ip,
      });
    });

    await publishChatUpdated(chat);
    await publishToRoom(userRoom(input.userId), RealtimeEvent.ChatUpdated, { chatId: chat.id });

    return { removed: true };
  }),

  join: protectedProcedure
    .input(z.object({ chatId: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      const chat = await findChat(ctx.db, input.chatId, ctx.membership.workspaceId);

      if (chat.type !== "CHANNEL" || chat.isPrivate) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "В этот чат нельзя вступить напрямую",
        });
      }

      const userId = ctx.session.user.id;
      await ctx.db.$transaction(async (tx) => {
        await tx.chatMember.upsert({
          where: { chatId_userId: { chatId: chat.id, userId } },
          create: { chatId: chat.id, userId },
          update: {},
        });
        await tx.readState.upsert({
          where: { chatId_userId: { chatId: chat.id, userId } },
          create: { chatId: chat.id, userId },
          update: {},
        });
      });

      await publishChatUpdated(chat);

      return { joined: true };
    }),

  leave: protectedProcedure
    .input(z.object({ chatId: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      const chat = await findChat(ctx.db, input.chatId, ctx.membership.workspaceId);
      const userId = ctx.session.user.id;
      const membership = chat.members.find((member) => member.userId === userId);

      if (!membership) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Вы не состоите в этом чате" });
      }

      if (chat.type === "DM") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Личный чат нельзя покинуть" });
      }

      await ctx.db.$transaction(async (tx) => {
        if (membership.role === "OWNER") {
          const successor =
            chat.members.find((member) => member.userId !== userId && member.role === "ADMIN") ??
            chat.members.find((member) => member.userId !== userId);

          if (successor) {
            await tx.chatMember.update({
              where: { chatId_userId: { chatId: chat.id, userId: successor.userId } },
              data: { role: "OWNER" },
            });
          }
        }

        await tx.chatMember.delete({
          where: { chatId_userId: { chatId: chat.id, userId } },
        });
        await tx.readState.deleteMany({ where: { chatId: chat.id, userId } });
      });

      await publishChatUpdated(chat);
      await publishToRoom(userRoom(userId), RealtimeEvent.ChatUpdated, { chatId: chat.id });

      return { left: true };
    }),

  markRead: protectedProcedure.input(chatMarkReadInputSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const membership = await ctx.db.chatMember.findUnique({
      where: { chatId_userId: { chatId: input.chatId, userId } },
      include: { chat: { select: { workspaceId: true } } },
    });

    if (!membership || membership.chat.workspaceId !== ctx.membership.workspaceId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Вы не состоите в этом чате" });
    }

    const message = await ctx.db.message.findFirst({
      where: { id: input.messageId, chatId: input.chatId },
      select: { id: true, createdAt: true },
    });

    if (!message) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Сообщение не найдено" });
    }

    const readState = await ctx.db.readState.findUnique({
      where: { chatId_userId: { chatId: input.chatId, userId } },
    });

    const alreadyAhead =
      readState?.lastReadAt && readState.lastReadAt.getTime() >= message.createdAt.getTime();

    if (alreadyAhead) {
      return {
        lastReadAt: readState?.lastReadAt?.toISOString() ?? null,
        unreadCount: readState?.unreadCount ?? 0,
      };
    }

    const newer = await ctx.db.message.count({
      where: {
        chatId: input.chatId,
        deletedAt: null,
        authorId: { not: userId },
        createdAt: { gt: message.createdAt },
      },
    });

    await ctx.db.$transaction([
      ctx.db.chatMember.update({
        where: { chatId_userId: { chatId: input.chatId, userId } },
        data: { lastReadMessageId: message.id },
      }),
      ctx.db.readState.upsert({
        where: { chatId_userId: { chatId: input.chatId, userId } },
        create: {
          chatId: input.chatId,
          userId,
          lastReadAt: message.createdAt,
          unreadCount: newer,
        },
        update: { lastReadAt: message.createdAt, unreadCount: newer },
      }),
      // Reading a chat clears its in-app notifications as well.
      ctx.db.notification.updateMany({
        where: { userId, chatId: input.chatId, readAt: null },
        data: { readAt: new Date() },
      }),
    ]);

    await publishToRoom(chatRoom(input.chatId), RealtimeEvent.ChatRead, {
      chatId: input.chatId,
      userId,
      messageId: message.id,
      lastReadAt: message.createdAt.toISOString(),
    });

    return { lastReadAt: message.createdAt.toISOString(), unreadCount: newer };
  }),

  setNotificationLevel: protectedProcedure
    .input(chatNotificationLevelInputSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const membership = await ctx.db.chatMember.findUnique({
        where: { chatId_userId: { chatId: input.chatId, userId } },
        include: { chat: { select: { workspaceId: true } } },
      });

      if (!membership || membership.chat.workspaceId !== ctx.membership.workspaceId) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Вы не состоите в этом чате" });
      }

      await ctx.db.chatMember.update({
        where: { chatId_userId: { chatId: input.chatId, userId } },
        data: { notificationLevel: input.level },
      });

      return { level: input.level };
    }),
});
