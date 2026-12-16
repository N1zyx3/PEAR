import { TRPCError } from "@trpc/server";
import {
  banMemberInputSchema,
  canGrantRoles,
  canModerateMember,
  highestPosition,
  memberRolesInputSchema,
  RealtimeEvent,
  unbanMemberInputSchema,
  userRoom,
} from "@pear/shared";

import { AuditAction, writeAudit } from "../../audit";
import { publishToRoom } from "../../events";
import { isBuiltInOwnerRole } from "../../roles";
import { permissionProcedure, protectedProcedure, router } from "../trpc";

const userSelect = {
  id: true,
  username: true,
  displayUsername: true,
  displayName: true,
  name: true,
  image: true,
  bio: true,
  timezone: true,
  lastSeenAt: true,
  bannedAt: true,
  banReason: true,
} as const;

export const membersRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const memberships = await ctx.db.membership.findMany({
      where: { workspaceId: ctx.membership.workspaceId },
      include: {
        user: { select: userSelect },
        roles: { include: { role: true } },
      },
      orderBy: [{ isOwner: "desc" }, { joinedAt: "asc" }],
    });

    return memberships.map((membership) => ({
      id: membership.id,
      userId: membership.userId,
      isOwner: membership.isOwner,
      nickname: membership.nickname,
      joinedAt: membership.joinedAt,
      user: membership.user,
      roles: membership.roles
        .map(({ role }) => ({
          id: role.id,
          name: role.name,
          color: role.color,
          position: role.position,
        }))
        .sort((a, b) => b.position - a.position),
    }));
  }),

  setRoles: permissionProcedure("manage_roles")
    .input(memberRolesInputSchema)
    .mutation(async ({ ctx, input }) => {
      const target = await ctx.db.membership.findFirst({
        where: { id: input.membershipId, workspaceId: ctx.membership.workspaceId },
        include: { roles: { include: { role: true } } },
      });

      if (!target) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Участник не найден" });
      }

      if (target.isOwner) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Роли владельца менять нельзя",
        });
      }

      if (target.userId === ctx.session.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Нельзя менять собственные роли",
        });
      }

      const roleIds = [...new Set(input.roleIds)];
      const roles = await ctx.db.role.findMany({
        where: { id: { in: roleIds }, workspaceId: ctx.membership.workspaceId },
      });

      if (roles.length !== roleIds.length) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Роль не найдена" });
      }

      if (roles.some(isBuiltInOwnerRole)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Роль владельца назначается только при создании пространства",
        });
      }

      if (!ctx.actor.isOwner) {
        const targetHighest = highestPosition(target.roles.map(({ role }) => role));

        if (targetHighest >= highestPosition(ctx.actor.roles)) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Нельзя менять роли участника с равной или высшей ролью",
          });
        }

        if (!canGrantRoles(ctx.actor, roles)) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Нельзя выдать роль выше своей",
          });
        }
      }

      await ctx.db.$transaction(async (tx) => {
        await tx.memberRole.deleteMany({ where: { membershipId: target.id } });

        if (roles.length > 0) {
          await tx.memberRole.createMany({
            data: roles.map((role) => ({ membershipId: target.id, roleId: role.id })),
          });
        }

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.MemberRolesChanged,
          targetType: "membership",
          targetId: target.id,
          metadata: {
            userId: target.userId,
            before: target.roles.map(({ role }) => role.name),
            after: roles.map((role) => role.name),
          },
          ip: ctx.ip,
        });
      });

      return { roleIds: roles.map((role) => role.id) };
    }),

  ban: permissionProcedure("ban_members")
    .input(banMemberInputSchema)
    .mutation(async ({ ctx, input }) => {
      const target = await ctx.db.membership.findFirst({
        where: { id: input.membershipId, workspaceId: ctx.membership.workspaceId },
        include: {
          user: { select: { id: true, bannedAt: true, username: true } },
          roles: { include: { role: true } },
        },
      });

      if (!target) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Участник не найден" });
      }

      if (target.userId === ctx.session.user.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нельзя забанить самого себя" });
      }

      if (
        !canModerateMember(ctx.actor, {
          isOwner: target.isOwner,
          roles: target.roles.map(({ role }) => role),
        })
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Нельзя забанить владельца или участника с равной/высшей ролью",
        });
      }

      const reason = input.reason?.trim() ? input.reason.trim() : null;
      const bannedAt = new Date();
      let revokedSessions = 0;

      await ctx.db.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.userId },
          data: { bannedAt, banReason: reason },
        });
        const deleted = await tx.session.deleteMany({ where: { userId: target.userId } });
        revokedSessions = deleted.count;

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.MemberBanned,
          targetType: "user",
          targetId: target.userId,
          metadata: {
            membershipId: target.id,
            username: target.user.username,
            reason,
            revokedSessions,
          },
          ip: ctx.ip,
        });
      });

      await publishToRoom(userRoom(target.userId), RealtimeEvent.MemberBanned, {
        userId: target.userId,
        membershipId: target.id,
        reason,
      });

      return { banned: true, bannedAt: bannedAt.toISOString(), revokedSessions };
    }),

  unban: permissionProcedure("ban_members")
    .input(unbanMemberInputSchema)
    .mutation(async ({ ctx, input }) => {
      const target = await ctx.db.membership.findFirst({
        where: { id: input.membershipId, workspaceId: ctx.membership.workspaceId },
        include: {
          user: { select: { id: true, bannedAt: true, username: true } },
          roles: { include: { role: true } },
        },
      });

      if (!target) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Участник не найден" });
      }

      if (
        !canModerateMember(ctx.actor, {
          isOwner: target.isOwner,
          roles: target.roles.map(({ role }) => role),
        })
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Нельзя разбанить участника с равной/высшей ролью",
        });
      }

      if (!target.user.bannedAt) {
        return { banned: false };
      }

      await ctx.db.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.userId },
          data: { bannedAt: null, banReason: null },
        });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.MemberUnbanned,
          targetType: "user",
          targetId: target.userId,
          metadata: { membershipId: target.id, username: target.user.username },
          ip: ctx.ip,
        });
      });

      return { banned: false };
    }),
});
