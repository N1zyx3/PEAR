import { TRPCError } from "@trpc/server";
import { profileUpdateSchema } from "@pear/shared";
import { z } from "zod";

import { AuditAction, writeAudit } from "../../audit";
import { protectedProcedure, router } from "../trpc";

export const profileRouter = router({
  update: protectedProcedure.input(profileUpdateSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;

    const updated = await ctx.db.user.update({
      where: { id: userId },
      data: {
        ...(input.displayName !== undefined
          ? { displayName: input.displayName, name: input.displayName }
          : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
        ...(input.image !== undefined ? { image: input.image } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.locale !== undefined ? { locale: input.locale } : {}),
      },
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

    return updated;
  }),

  sessions: protectedProcedure.query(async ({ ctx }) => {
    const currentSessionId = ctx.session.session.id;
    const sessions = await ctx.db.session.findMany({
      where: { userId: ctx.session.user.id, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        createdAt: true,
        updatedAt: true,
        expiresAt: true,
        ipAddress: true,
        userAgent: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return sessions.map((session) => ({
      ...session,
      current: session.id === currentSessionId,
    }));
  }),

  revokeSession: protectedProcedure
    .input(z.object({ sessionId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const session = await ctx.db.session.findFirst({
        where: { id: input.sessionId, userId: ctx.session.user.id },
      });

      if (!session) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Сессия не найдена" });
      }

      const current = session.id === ctx.session.session.id;
      const ip = session.ipAddress;

      await ctx.db.$transaction(async (tx) => {
        await tx.session.delete({ where: { id: session.id } });
        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.SessionRevoked,
          targetType: "session",
          targetId: session.id,
          metadata: { current, sessionIp: ip },
          ip: ctx.ip,
        });
      });

      return { revoked: true, current };
    }),
});
