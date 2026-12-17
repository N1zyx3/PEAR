import type { Prisma } from "@pear/db";
import {
  BUILT_IN_MINI_APPS,
  findMiniAppDefinition,
  hasPermission,
  MINI_APP_METHOD_SCOPES,
  miniAppCallInputSchema,
  miniAppEnabledInputSchema,
  miniAppInstallInputSchema,
  miniAppMethodSchemas,
  miniAppSlugInputSchema,
  normalizeMiniAppScopes,
  type MiniAppScope,
} from "@pear/shared";
import { TRPCError } from "@trpc/server";

import { getMiniAppSource } from "../../../mini-apps";
import { AuditAction, writeAudit } from "../../audit";
import { callMiniApp, miniAppStorageRecord, syncBuiltInMiniApps } from "../../mini-apps";
import { enforceRateLimit } from "../../rate-limit";
import { permissionProcedure, protectedProcedure, router } from "../trpc";

function readScopes(values: readonly string[]): MiniAppScope[] {
  return normalizeMiniAppScopes(values);
}

export const appsRouter = router({
  /**
   * Registry view: installed apps first, then the rest of the built-in catalog.
   * The `mini_apps` table is upserted here so a fresh database needs no seed.
   */
  list: protectedProcedure.query(async ({ ctx }) => {
    await syncBuiltInMiniApps(ctx.db);

    const installs = await ctx.db.miniAppInstall.findMany({
      where: { workspaceId: ctx.membership.workspaceId },
      include: {
        app: true,
        installedBy: {
          select: { id: true, name: true, displayName: true, username: true },
        },
      },
      orderBy: { installedAt: "asc" },
    });

    const installedSlugs = new Set(installs.map((install) => install.app.slug));

    return {
      canManage: hasPermission(ctx.actor, "manage_apps"),
      installed: installs.map((install) => ({
        id: install.id,
        slug: install.app.slug,
        name: install.app.name,
        description: install.app.description,
        icon: install.app.icon,
        version: install.app.version,
        scopes: readScopes(install.scopes),
        enabled: install.enabled,
        installedAt: install.installedAt,
        installedBy: install.installedBy
          ? {
              id: install.installedBy.id,
              displayName:
                install.installedBy.displayName ??
                install.installedBy.name ??
                install.installedBy.username,
            }
          : null,
      })),
      available: BUILT_IN_MINI_APPS.filter((app) => !installedSlugs.has(app.slug)).map((app) => ({
        slug: app.slug,
        name: app.name,
        description: app.description,
        icon: app.icon,
        version: app.version,
        author: app.author,
        scopes: [...app.scopes],
      })),
    };
  }),

  install: permissionProcedure("manage_apps")
    .input(miniAppInstallInputSchema)
    .mutation(async ({ ctx, input }) => {
      const definition = findMiniAppDefinition(input.slug);

      if (!definition) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Приложение не найдено в реестре" });
      }

      await syncBuiltInMiniApps(ctx.db);

      const app = await ctx.db.miniApp.findUnique({ where: { slug: input.slug } });

      if (!app) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Приложение не найдено в реестре" });
      }

      const requested = readScopes(input.scopes);
      const declared = new Set(definition.scopes);
      const extra = requested.find((scope) => !declared.has(scope));

      if (extra) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Приложение не запрашивает право ${extra}`,
        });
      }

      // No explicit selection means "grant everything the manifest declares".
      const scopes = requested.length > 0 ? requested : [...definition.scopes];
      const workspaceId = ctx.membership.workspaceId;

      const install = await ctx.db.$transaction(async (tx) => {
        const saved = await tx.miniAppInstall.upsert({
          where: { workspaceId_appId: { workspaceId, appId: app.id } },
          create: {
            workspaceId,
            appId: app.id,
            installedById: ctx.session.user.id,
            scopes,
            enabled: true,
          },
          update: { scopes, enabled: true },
        });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.MiniAppInstalled,
          targetType: "mini_app",
          targetId: app.id,
          metadata: { slug: app.slug, scopes },
          ip: ctx.ip,
        });

        return saved;
      });

      return {
        slug: app.slug,
        scopes: readScopes(install.scopes),
        enabled: install.enabled,
      };
    }),

  uninstall: permissionProcedure("manage_apps")
    .input(miniAppSlugInputSchema)
    .mutation(async ({ ctx, input }) => {
      const app = await ctx.db.miniApp.findUnique({ where: { slug: input.slug } });

      if (!app) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Приложение не найдено" });
      }

      const install = await ctx.db.miniAppInstall.findUnique({
        where: {
          workspaceId_appId: { workspaceId: ctx.membership.workspaceId, appId: app.id },
        },
      });

      if (!install) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Приложение не установлено" });
      }

      await ctx.db.$transaction(async (tx) => {
        await tx.miniAppInstall.delete({ where: { id: install.id } });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.MiniAppUninstalled,
          targetType: "mini_app",
          targetId: app.id,
          metadata: { slug: app.slug },
          ip: ctx.ip,
        });
      });

      return { removed: true };
    }),

  setEnabled: permissionProcedure("manage_apps")
    .input(miniAppEnabledInputSchema)
    .mutation(async ({ ctx, input }) => {
      const app = await ctx.db.miniApp.findUnique({ where: { slug: input.slug } });

      if (!app) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Приложение не найдено" });
      }

      const install = await ctx.db.miniAppInstall.findUnique({
        where: {
          workspaceId_appId: { workspaceId: ctx.membership.workspaceId, appId: app.id },
        },
      });

      if (!install) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Приложение не установлено" });
      }

      await ctx.db.$transaction(async (tx) => {
        await tx.miniAppInstall.update({
          where: { id: install.id },
          data: { enabled: input.enabled },
        });

        await writeAudit(tx, {
          actorId: ctx.session.user.id,
          action: AuditAction.MiniAppUpdated,
          targetType: "mini_app",
          targetId: app.id,
          metadata: { slug: app.slug, enabled: input.enabled },
          ip: ctx.ip,
        });
      });

      return { enabled: input.enabled };
    }),

  /** Returns the sandboxed document for `iframe.srcdoc`; it is never public. */
  launch: protectedProcedure.input(miniAppSlugInputSchema).query(async ({ ctx, input }) => {
    const install = await ctx.db.miniAppInstall.findFirst({
      where: {
        workspaceId: ctx.membership.workspaceId,
        app: { slug: input.slug },
      },
      include: { app: true },
    });

    if (!install) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Приложение не установлено" });
    }

    if (!install.enabled) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Приложение отключено администратором",
      });
    }

    const html = getMiniAppSource(input.slug);

    if (!html) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Исходники приложения недоступны" });
    }

    const user = await ctx.db.user.findUniqueOrThrow({
      where: { id: ctx.session.user.id },
      select: {
        id: true,
        name: true,
        displayName: true,
        username: true,
        timezone: true,
        locale: true,
      },
    });

    return {
      html,
      app: {
        slug: install.app.slug,
        name: install.app.name,
        icon: install.app.icon ?? "▣",
        version: install.app.version,
      },
      scopes: readScopes(install.scopes),
      user: {
        id: user.id,
        displayName: user.displayName ?? user.name,
        username: user.username,
        timezone: user.timezone,
      },
      locale: user.locale === "en" ? ("en" as const) : ("ru" as const),
    };
  }),

  /**
   * Single capability endpoint. Scopes are the *app's* grants; data access is
   * additionally limited by the invoking user's own membership and channel
   * rights, so a granted scope can never exceed what the user sees in the UI.
   * (`call` would collide with Function.prototype in tRPC's router proxy.)
   */
  invoke: protectedProcedure.input(miniAppCallInputSchema).mutation(async ({ ctx, input }) => {
    await enforceRateLimit({
      scope: "apps.invoke",
      identifier: ctx.session.user.id,
      limit: 120,
      windowSeconds: 60,
    });

    const workspaceId = ctx.membership.workspaceId;
    const install = await ctx.db.miniAppInstall.findFirst({
      where: { workspaceId, app: { slug: input.slug } },
      include: { app: { select: { slug: true } } },
    });

    if (!install || !install.enabled) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Приложение не установлено или отключено",
      });
    }

    const required = MINI_APP_METHOD_SCOPES[input.method];
    const granted = new Set(readScopes(install.scopes));

    if (required && !granted.has(required)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: `Приложение не получило право ${required}`,
      });
    }

    const params = miniAppMethodSchemas[input.method].parse(input.params ?? {});
    const outcome = await callMiniApp({
      db: ctx.db,
      workspaceId,
      userId: ctx.session.user.id,
      storage: miniAppStorageRecord(install.storage),
      method: input.method,
      params,
    });

    if (outcome.storage) {
      await ctx.db.miniAppInstall.update({
        where: { id: install.id },
        data: { storage: outcome.storage as Prisma.InputJsonValue },
      });
    }

    return outcome.result;
  }),
});
