import { hasPermission, type Permission } from "@pear/shared";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";

import { actorFromContext, type AuthenticatedContext, type TRPCContext } from "./context";

const t = initTRPC.context<TRPCContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      data: {
        ...shape.data,
        zodError: error.cause instanceof ZodError ? error.cause.flatten() : null,
      },
    };
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;
export const middleware = t.middleware;

/**
 * Ensures there is a session *and* a workspace membership. Sessions without a
 * membership only exist during a failed half-registration and are rejected.
 */
export const protectedProcedure = t.procedure.use(async ({ ctx, next }) => {
  if (!ctx.session?.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Требуется вход" });
  }

  if (!ctx.membership) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Учётная запись не привязана к рабочему пространству",
    });
  }

  return next({
    ctx: {
      ...ctx,
      session: ctx.session,
      membership: ctx.membership,
      actor: actorFromContext(ctx),
    } satisfies AuthenticatedContext,
  });
});

export function permissionProcedure(permission: Permission) {
  return protectedProcedure.use(async ({ ctx, next }) => {
    if (!hasPermission(ctx.actor, permission)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Недостаточно прав для этого действия",
      });
    }

    return next();
  });
}
