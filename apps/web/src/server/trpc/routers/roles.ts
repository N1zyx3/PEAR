import { TRPCError } from "@trpc/server";
import {
  canManageRole,
  collectPermissions,
  roleCreateInputSchema,
  roleUpdateInputSchema,
  type Permission,
} from "@pear/shared";
import { z } from "zod";

import { AuditAction, writeAudit } from "../../audit";
import { isBuiltInOwnerRole } from "../../roles";
import type { AuthenticatedContext } from "../context";
import { permissionProcedure, protectedProcedure, router } from "../trpc";

function assertGrantablePermissions(ctx: AuthenticatedContext, permissions: Permission[]): void {
  if (ctx.actor.isOwner) {
    return;
  }

  const granted = collectPermissions(ctx.actor.roles);

  if (permissions.some((permission) => !granted.has(permission))) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Нельзя выдать права, которых нет у вас",
    });
  }
}

function assertPosition(ctx: AuthenticatedContext, position: number): void {
  if (!canManageRole(ctx.actor, { position, permissions: [] })) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Позиция роли должна быть ниже вашей",
    });
  }
}

export const rolesRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const roles = await ctx.db.role.findMany({
      where: { workspaceId: ctx.membership.workspaceId },
      include: { _count: { select: { members: true } } },
      orderBy: [{ position: "desc" }, { name: "asc" }],
    });

    return roles.map((role) => ({
      id: role.id,
      name: role.name,
      color: role.color,
      position: role.position,
      permissions: role.permissions,
      isDefault: role.isDefault,
      isMentionable: role.isMentionable,
      memberCount: role._count.members,
      isProtected: isBuiltInOwnerRole(role),
    }));
  }),

  create: permissionProcedure("manage_roles")
    .input(roleCreateInputSchema)
    .mutation(async ({ ctx, input }) => {
      assertPosition(ctx, input.position);
      assertGrantablePermissions(ctx, input.permissions);

      const duplicate = await ctx.db.role.findFirst({
        where: { workspaceId: ctx.membership.workspaceId, name: input.name },
        select: { id: true },
      });

      if (duplicate) {
        throw new TRPCError({ code: "CONFLICT", message: "Роль с таким названием уже есть" });
      }

      const role = await ctx.db.$transaction(async (tx) => {
        const created = await tx.role.create({
          data: {
            workspaceId: ctx.membership.workspaceId,
            name: input.name,
            color: input.color,
            position: input.position,
            permissions: input.permissions,
            isMentionable: input.isMentionable,
          },
        });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.RoleCreated,
          targetType: "role",
          targetId: created.id,
          metadata: { name: created.name, position: created.position },
          ip: ctx.ip,
        });

        return created;
      });

      return {
        id: role.id,
        name: role.name,
        color: role.color,
        position: role.position,
        permissions: role.permissions,
        isDefault: role.isDefault,
        isMentionable: role.isMentionable,
        memberCount: 0,
        isProtected: false,
      };
    }),

  update: permissionProcedure("manage_roles")
    .input(roleUpdateInputSchema)
    .mutation(async ({ ctx, input }) => {
      const role = await ctx.db.role.findFirst({
        where: { id: input.roleId, workspaceId: ctx.membership.workspaceId },
      });

      if (!role) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Роль не найдена" });
      }

      if (isBuiltInOwnerRole(role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Роль владельца изменить нельзя" });
      }

      if (!canManageRole(ctx.actor, role)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Нельзя изменить равную или высшую роль",
        });
      }

      if (input.position !== undefined) {
        assertPosition(ctx, input.position);
      }

      if (input.permissions !== undefined) {
        assertGrantablePermissions(ctx, input.permissions);
      }

      if (input.name && input.name !== role.name) {
        const duplicate = await ctx.db.role.findFirst({
          where: {
            workspaceId: ctx.membership.workspaceId,
            name: input.name,
            id: { not: role.id },
          },
          select: { id: true },
        });

        if (duplicate) {
          throw new TRPCError({ code: "CONFLICT", message: "Роль с таким названием уже есть" });
        }
      }

      const updated = await ctx.db.$transaction(async (tx) => {
        const next = await tx.role.update({
          where: { id: role.id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.color !== undefined ? { color: input.color } : {}),
            ...(input.position !== undefined ? { position: input.position } : {}),
            ...(input.permissions !== undefined ? { permissions: input.permissions } : {}),
            ...(input.isMentionable !== undefined ? { isMentionable: input.isMentionable } : {}),
          },
        });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.RoleUpdated,
          targetType: "role",
          targetId: role.id,
          metadata: { before: role.name, after: next.name },
          ip: ctx.ip,
        });

        return next;
      });

      return {
        id: updated.id,
        name: updated.name,
        color: updated.color,
        position: updated.position,
        permissions: updated.permissions,
        isDefault: updated.isDefault,
        isMentionable: updated.isMentionable,
        isProtected: false,
      };
    }),

  delete: permissionProcedure("manage_roles")
    .input(z.object({ roleId: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      const role = await ctx.db.role.findFirst({
        where: { id: input.roleId, workspaceId: ctx.membership.workspaceId },
      });

      if (!role) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Роль не найдена" });
      }

      if (isBuiltInOwnerRole(role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Роль владельца удалить нельзя" });
      }

      if (role.isDefault) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Роль по умолчанию удалить нельзя" });
      }

      if (!canManageRole(ctx.actor, role)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Нельзя удалить равную или высшую роль",
        });
      }

      await ctx.db.$transaction(async (tx) => {
        await tx.role.delete({ where: { id: role.id } });
        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.RoleDeleted,
          targetType: "role",
          targetId: role.id,
          metadata: { name: role.name },
          ip: ctx.ip,
        });
      });

      return { deleted: true };
    }),
});
