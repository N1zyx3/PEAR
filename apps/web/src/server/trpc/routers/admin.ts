import { TRPCError } from "@trpc/server";
import {
  channelArchiveInputSchema,
  channelOverrideDeleteInputSchema,
  channelOverrideInputSchema,
  RealtimeEvent,
  userRoom,
} from "@pear/shared";

import { AuditAction, writeAudit } from "../../audit";
import { publishToRoom } from "../../events";
import { isBuiltInOwnerRole } from "../../roles";
import { permissionProcedure, router } from "../trpc";

async function publishMembersUpdated(
  members: readonly { userId: string }[],
  chatId: string,
): Promise<void> {
  await Promise.all(
    members.map((member) =>
      publishToRoom(userRoom(member.userId), RealtimeEvent.ChatUpdated, { chatId }),
    ),
  );
}

export const adminRouter = router({
  stats: permissionProcedure("manage_workspace").query(async ({ ctx }) => {
    const workspaceId = ctx.membership.workspaceId;
    const now = new Date();

    const [
      members,
      banned,
      roles,
      chats,
      chatGroups,
      archivedChats,
      messages,
      scheduledMessages,
      deletedMessages,
      attachments,
      attachmentGroups,
      sessions,
      linkPreviews,
    ] = await Promise.all([
      ctx.db.membership.count({ where: { workspaceId } }),
      ctx.db.membership.count({
        where: { workspaceId, user: { bannedAt: { not: null } } },
      }),
      ctx.db.role.count({ where: { workspaceId } }),
      ctx.db.chat.count({ where: { workspaceId } }),
      ctx.db.chat.groupBy({ by: ["type"], where: { workspaceId }, _count: { _all: true } }),
      ctx.db.chat.count({ where: { workspaceId, archivedAt: { not: null } } }),
      ctx.db.message.count({ where: { chat: { workspaceId } } }),
      ctx.db.message.count({
        where: {
          chat: { workspaceId },
          sentAt: null,
          scheduledFor: { not: null },
          deletedAt: null,
        },
      }),
      ctx.db.message.count({ where: { chat: { workspaceId }, deletedAt: { not: null } } }),
      ctx.db.attachment.count({ where: { uploader: { memberships: { some: { workspaceId } } } } }),
      ctx.db.attachment.groupBy({
        by: ["status"],
        where: { uploader: { memberships: { some: { workspaceId } } } },
        _count: { _all: true },
        _sum: { size: true },
      }),
      ctx.db.session.count({
        where: {
          expiresAt: { gt: now },
          user: { memberships: { some: { workspaceId } } },
        },
      }),
      ctx.db.linkPreview.count(),
    ]);

    let databaseBytes: number | null = null;
    try {
      const rows = await ctx.db.$queryRaw<{ size: bigint | number }[]>`
        SELECT pg_database_size(current_database()) AS size
      `;
      databaseBytes = Number(rows[0]?.size ?? 0);
    } catch {
      databaseBytes = null;
    }

    const chatByType: Record<string, number> = { DM: 0, GROUP: 0, CHANNEL: 0 };
    for (const group of chatGroups) {
      chatByType[group.type] = group._count._all;
    }

    const attachmentsByStatus: Record<string, { count: number; bytes: number }> = {
      PENDING: { count: 0, bytes: 0 },
      READY: { count: 0, bytes: 0 },
      FAILED: { count: 0, bytes: 0 },
    };
    for (const group of attachmentGroups) {
      attachmentsByStatus[group.status] = {
        count: group._count._all,
        bytes: group._sum.size ?? 0,
      };
    }

    return {
      generatedAt: now.toISOString(),
      members,
      banned,
      roles,
      chats,
      archivedChats,
      chatByType,
      messages,
      scheduledMessages,
      deletedMessages,
      attachments,
      attachmentsByStatus,
      activeSessions: sessions,
      linkPreviews,
      databaseBytes,
    };
  }),

  channels: permissionProcedure("manage_channels").query(async ({ ctx }) => {
    const workspaceId = ctx.membership.workspaceId;
    const chats = await ctx.db.chat.findMany({
      where: { workspaceId, type: { in: ["GROUP", "CHANNEL"] } },
      include: {
        _count: { select: { members: true, messages: true } },
        overrides: {
          include: { role: { select: { id: true, name: true, color: true, position: true } } },
          orderBy: { roleId: "asc" },
        },
      },
      orderBy: [{ archivedAt: "asc" }, { createdAt: "desc" }],
      take: 200,
    });

    return chats.map((chat) => ({
      id: chat.id,
      type: chat.type,
      name: chat.name,
      topic: chat.topic,
      isPrivate: chat.isPrivate,
      slowmode: chat.slowmode,
      archivedAt: chat.archivedAt,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      memberCount: chat._count.members,
      messageCount: chat._count.messages,
      overrides: chat.overrides.map((override) => ({
        role: override.role,
        allow: override.allow,
        deny: override.deny,
      })),
    }));
  }),

  setChannelOverride: permissionProcedure("manage_channels")
    .input(channelOverrideInputSchema)
    .mutation(async ({ ctx, input }) => {
      const workspaceId = ctx.membership.workspaceId;
      const chat = await ctx.db.chat.findFirst({
        where: { id: input.chatId, workspaceId, type: { not: "DM" } },
        include: { members: { select: { userId: true } } },
      });

      if (!chat) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Канал не найден" });
      }

      const role = await ctx.db.role.findFirst({
        where: { id: input.roleId, workspaceId },
      });

      if (!role) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Роль не найдена" });
      }

      if (isBuiltInOwnerRole(role)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Ограничения канала не применяются к роли владельца",
        });
      }

      const allow = [...new Set(input.allow)];
      const deny = [...new Set(input.deny)];

      const override = await ctx.db.$transaction(async (tx) => {
        const saved = await tx.channelOverride.upsert({
          where: { chatId_roleId: { chatId: chat.id, roleId: role.id } },
          create: { chatId: chat.id, roleId: role.id, allow, deny },
          update: { allow, deny },
        });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.ChannelOverrideUpdated,
          targetType: "chat",
          targetId: chat.id,
          metadata: { roleId: role.id, roleName: role.name, allow, deny },
          ip: ctx.ip,
        });

        return saved;
      });

      await publishMembersUpdated(chat.members, chat.id);

      return {
        roleId: override.roleId,
        allow: override.allow,
        deny: override.deny,
      };
    }),

  removeChannelOverride: permissionProcedure("manage_channels")
    .input(channelOverrideDeleteInputSchema)
    .mutation(async ({ ctx, input }) => {
      const workspaceId = ctx.membership.workspaceId;
      const chat = await ctx.db.chat.findFirst({
        where: { id: input.chatId, workspaceId, type: { not: "DM" } },
        include: { members: { select: { userId: true } } },
      });

      if (!chat) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Канал не найден" });
      }

      const role = await ctx.db.role.findFirst({
        where: { id: input.roleId, workspaceId },
        select: { id: true, name: true },
      });

      if (!role) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Роль не найдена" });
      }

      await ctx.db.$transaction(async (tx) => {
        await tx.channelOverride.deleteMany({
          where: { chatId: chat.id, roleId: role.id },
        });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.ChannelOverrideDeleted,
          targetType: "chat",
          targetId: chat.id,
          metadata: { roleId: role.id, roleName: role.name },
          ip: ctx.ip,
        });
      });

      await publishMembersUpdated(chat.members, chat.id);

      return { removed: true };
    }),

  setChannelArchived: permissionProcedure("manage_channels")
    .input(channelArchiveInputSchema)
    .mutation(async ({ ctx, input }) => {
      const chat = await ctx.db.chat.findFirst({
        where: {
          id: input.chatId,
          workspaceId: ctx.membership.workspaceId,
          type: { not: "DM" },
        },
        include: { members: { select: { userId: true } } },
      });

      if (!chat) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Канал не найден" });
      }

      const archivedAt = input.archived ? new Date() : null;

      await ctx.db.$transaction(async (tx) => {
        await tx.chat.update({ where: { id: chat.id }, data: { archivedAt } });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: input.archived ? AuditAction.ChannelArchived : AuditAction.ChannelRestored,
          targetType: "chat",
          targetId: chat.id,
          metadata: { name: chat.name, type: chat.type },
          ip: ctx.ip,
        });
      });

      await publishMembersUpdated(chat.members, chat.id);

      return { archived: input.archived, archivedAt: archivedAt?.toISOString() ?? null };
    }),
});
