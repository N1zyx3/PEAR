import { TRPCError } from "@trpc/server";
import { workspaceUpdateInputSchema } from "@pear/shared";
import { z } from "zod";

import { AuditAction, writeAudit } from "../../audit";
import { inviteValidity } from "../../invites";
import { rolePermissions } from "../context";
import { permissionProcedure, protectedProcedure, router } from "../trpc";

export const workspaceRouter = router({
  overview: protectedProcedure.query(async ({ ctx }) => {
    const user = await ctx.db.user.findUniqueOrThrow({
      where: { id: ctx.session.user.id },
      select: {
        id: true,
        name: true,
        username: true,
        displayUsername: true,
        displayName: true,
        email: true,
        image: true,
        bio: true,
        timezone: true,
        locale: true,
        createdAt: true,
      },
    });

    const [members, roleCount, invites] = await Promise.all([
      ctx.db.membership.count({ where: { workspaceId: ctx.membership.workspaceId } }),
      ctx.db.role.count({ where: { workspaceId: ctx.membership.workspaceId } }),
      ctx.db.invite.findMany({
        where: { revokedAt: null },
        select: { uses: true, maxUses: true, expiresAt: true, revokedAt: true },
      }),
    ]);

    const activeInvites = invites.filter((invite) => inviteValidity(invite) === null).length;

    return {
      user,
      workspace: {
        id: ctx.membership.workspace.id,
        name: ctx.membership.workspace.name,
        slug: ctx.membership.workspace.slug,
        createdAt: ctx.membership.workspace.createdAt,
      },
      membership: {
        id: ctx.membership.id,
        isOwner: ctx.membership.isOwner,
        nickname: ctx.membership.nickname,
        joinedAt: ctx.membership.joinedAt,
      },
      roles: ctx.membership.roles
        .map(({ role }) => ({
          id: role.id,
          name: role.name,
          color: role.color,
          position: role.position,
        }))
        .sort((a, b) => b.position - a.position),
      permissions: rolePermissions(ctx),
      counts: { members, roles: roleCount, activeInvites },
    };
  }),

  update: permissionProcedure("manage_workspace")
    .input(workspaceUpdateInputSchema)
    .mutation(async ({ ctx, input }) => {
      if (!input.name) {
        return { id: ctx.membership.workspace.id, name: ctx.membership.workspace.name };
      }

      const workspace = await ctx.db.$transaction(async (tx) => {
        const updated = await tx.workspace.update({
          where: { id: ctx.membership.workspaceId },
          data: { name: input.name },
        });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.WorkspaceUpdated,
          targetType: "workspace",
          targetId: updated.id,
          metadata: {
            before: ctx.membership.workspace.name,
            after: updated.name,
          },
          ip: ctx.ip,
        });

        return updated;
      });

      return { id: workspace.id, name: workspace.name };
    }),

  removeMember: permissionProcedure("kick_members")
    .input(z.object({ membershipId: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      const target = await ctx.db.membership.findFirst({
        where: { id: input.membershipId, workspaceId: ctx.membership.workspaceId },
      });

      if (!target) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Участник не найден" });
      }

      if (target.isOwner) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Владельца нельзя исключить" });
      }

      if (target.userId === ctx.session.user.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нельзя исключить самого себя" });
      }

      if (!ctx.actor.isOwner) {
        const actorPosition = ctx.actor.roles.reduce(
          (highest, role) => Math.max(highest, role.position),
          -1,
        );
        const targetRoles = await ctx.db.memberRole.findMany({
          where: { membershipId: target.id },
          include: { role: true },
        });
        const highestTarget = targetRoles.reduce(
          (highest, { role }) => Math.max(highest, role.position),
          -1,
        );

        if (highestTarget >= actorPosition) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Нельзя исключить участника с равной или высшей ролью",
          });
        }
      }

      await ctx.db.$transaction(async (tx) => {
        await tx.membership.delete({ where: { id: target.id } });
        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.MemberRemoved,
          targetType: "membership",
          targetId: target.id,
          metadata: { removed: true, userId: target.userId },
          ip: ctx.ip,
        });
      });

      return { removed: true };
    }),
});
