import { TRPCError } from "@trpc/server";
import { canGrantRoles, inviteCreateInputSchema, inviteListInputSchema } from "@pear/shared";
import { z } from "zod";

import { AuditAction, writeAudit } from "../../audit";
import { generateInviteCode, inviteValidity } from "../../invites";
import { isBuiltInOwnerRole } from "../../roles";
import { permissionProcedure, router } from "../trpc";

const INVITE_CREATE_ATTEMPTS = 5;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export const invitesRouter = router({
  list: permissionProcedure("create_invites")
    .input(inviteListInputSchema)
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db.invite.findMany({
        where: {
          OR: [{ roleId: null }, { role: { workspaceId: ctx.membership.workspaceId } }],
        },
        include: {
          role: { select: { id: true, name: true, color: true } },
          createdBy: {
            select: { id: true, username: true, displayName: true, image: true },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: input.limit + 1,
        ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
      });

      const hasMore = rows.length > input.limit;
      const items = (hasMore ? rows.slice(0, input.limit) : rows).map((invite) => {
        const reason = inviteValidity(invite);

        return {
          id: invite.id,
          code: invite.code,
          role: invite.role,
          maxUses: invite.maxUses,
          uses: invite.uses,
          expiresAt: invite.expiresAt,
          revokedAt: invite.revokedAt,
          createdAt: invite.createdAt,
          createdBy: invite.createdBy,
          valid: reason === null,
          reason,
        };
      });

      return {
        items,
        nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
      };
    }),

  create: permissionProcedure("create_invites")
    .input(inviteCreateInputSchema)
    .mutation(async ({ ctx, input }) => {
      let role = null;

      if (input.roleId) {
        role = await ctx.db.role.findFirst({
          where: { id: input.roleId, workspaceId: ctx.membership.workspaceId },
        });

        if (!role) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Роль не найдена" });
        }

        if (isBuiltInOwnerRole(role)) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Инвайт с ролью владельца создать нельзя",
          });
        }

        if (!canGrantRoles(ctx.actor, [role])) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Нельзя выдать роль выше своей",
          });
        }
      } else {
        role = await ctx.db.role.findFirst({
          where: { workspaceId: ctx.membership.workspaceId, isDefault: true },
        });
      }

      const expiresAt = input.expiresInHours
        ? new Date(Date.now() + input.expiresInHours * 60 * 60 * 1000)
        : null;

      for (let attempt = 0; attempt < INVITE_CREATE_ATTEMPTS; attempt += 1) {
        try {
          const invite = await ctx.db.$transaction(async (tx) => {
            const created = await tx.invite.create({
              data: {
                code: generateInviteCode(),
                createdById: ctx.session.user.id,
                roleId: role?.id ?? null,
                maxUses: input.maxUses,
                expiresAt,
              },
            });

            await writeAudit(tx, {
              actorId: ctx.session.user.id,
              action: AuditAction.InviteCreated,
              targetType: "invite",
              targetId: created.id,
              metadata: {
                code: created.code,
                role: role?.name ?? null,
                maxUses: created.maxUses,
                expiresAt: created.expiresAt?.toISOString() ?? null,
              },
              ip: ctx.ip,
            });

            return created;
          });

          return {
            id: invite.id,
            code: invite.code,
            role: role ? { id: role.id, name: role.name, color: role.color } : null,
            maxUses: invite.maxUses,
            uses: invite.uses,
            expiresAt: invite.expiresAt,
            revokedAt: invite.revokedAt,
            createdAt: invite.createdAt,
            valid: true,
            reason: null,
          };
        } catch (error) {
          if (!isUniqueViolation(error)) {
            throw error;
          }
        }
      }

      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Не удалось сгенерировать код инвайта",
      });
    }),

  revoke: permissionProcedure("create_invites")
    .input(z.object({ inviteId: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      const invite = await ctx.db.invite.findUnique({
        where: { id: input.inviteId },
        include: { role: true },
      });

      if (!invite || (invite.role && invite.role.workspaceId !== ctx.membership.workspaceId)) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Инвайт не найден" });
      }

      if (
        invite.role &&
        !isBuiltInOwnerRole(invite.role) &&
        !canGrantRoles(ctx.actor, [invite.role])
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Нельзя отозвать инвайт с ролью выше своей",
        });
      }

      if (invite.revokedAt) {
        return { revoked: true };
      }

      await ctx.db.$transaction(async (tx) => {
        await tx.invite.update({
          where: { id: invite.id },
          data: { revokedAt: new Date() },
        });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.InviteRevoked,
          targetType: "invite",
          targetId: invite.id,
          metadata: { code: invite.code },
          ip: ctx.ip,
        });
      });

      return { revoked: true };
    }),
});
