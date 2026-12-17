import type { PrismaClient } from "@pear/db";
import { BUILT_IN_MINI_APPS, writeMiniAppStorage, type MiniAppMethod } from "@pear/shared";
import { TRPCError } from "@trpc/server";

/** Upserts the code-defined catalog so installs always reference a real app row. */
export async function syncBuiltInMiniApps(db: PrismaClient): Promise<void> {
  await Promise.all(
    BUILT_IN_MINI_APPS.map((app) =>
      db.miniApp.upsert({
        where: { slug: app.slug },
        create: {
          slug: app.slug,
          name: app.name,
          description: app.description,
          version: app.version,
          author: app.author,
          icon: app.icon,
          scopes: [...app.scopes],
          isBuiltIn: true,
        },
        update: {
          name: app.name,
          description: app.description,
          version: app.version,
          author: app.author,
          icon: app.icon,
          scopes: [...app.scopes],
        },
      }),
    ),
  );
}

export function miniAppStorageRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

export interface MiniAppCallInput {
  db: PrismaClient;
  workspaceId: string;
  userId: string;
  storage: Record<string, unknown>;
  method: MiniAppMethod;
  params: unknown;
}

export interface MiniAppCallResult {
  result: unknown;
  /** Present when the call changed app storage; the router persists it. */
  storage?: Record<string, unknown>;
}

/**
 * Executes one capability call on behalf of the *current user*. Scope checks
 * happen in the router; this layer only enforces data access rules that mirror
 * the normal UI (no DMs, no private channels without membership, no scheduled
 * or deleted messages).
 */
export async function callMiniApp(input: MiniAppCallInput): Promise<MiniAppCallResult> {
  const { db, userId, workspaceId } = input;

  switch (input.method) {
    case "workspace.get": {
      const [workspace, user] = await Promise.all([
        db.workspace.findUnique({
          where: { id: workspaceId },
          select: { id: true, name: true, slug: true, _count: { select: { memberships: true } } },
        }),
        db.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            name: true,
            displayName: true,
            username: true,
            timezone: true,
            image: true,
          },
        }),
      ]);

      if (!workspace) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Пространство не найдено" });
      }

      return {
        result: {
          id: workspace.id,
          name: workspace.name,
          slug: workspace.slug,
          memberCount: workspace._count.memberships,
          timezone: user?.timezone ?? "UTC",
          user: user
            ? {
                id: user.id,
                displayName: user.displayName ?? user.name,
                username: user.username,
                image: user.image,
              }
            : null,
        },
      };
    }

    case "members.list": {
      const members = await db.membership.findMany({
        where: { workspaceId },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              displayName: true,
              username: true,
              image: true,
              timezone: true,
              lastSeenAt: true,
            },
          },
          roles: {
            include: {
              role: { select: { id: true, name: true, color: true, position: true } },
            },
          },
        },
        orderBy: { joinedAt: "asc" },
        take: 200,
      });

      return {
        result: {
          items: members.map((member) => ({
            userId: member.userId,
            displayName: member.user.displayName ?? member.user.name,
            username: member.user.username,
            image: member.user.image,
            timezone: member.user.timezone,
            lastSeenAt: member.user.lastSeenAt,
            roles: member.roles.map(({ role }) => ({
              id: role.id,
              name: role.name,
              color: role.color,
              position: role.position,
            })),
          })),
        },
      };
    }

    case "chats.list": {
      const chats = await db.chat.findMany({
        where: {
          workspaceId,
          archivedAt: null,
          type: { in: ["GROUP", "CHANNEL"] },
          OR: [{ members: { some: { userId } } }, { type: "CHANNEL", isPrivate: false }],
        },
        select: {
          id: true,
          name: true,
          topic: true,
          type: true,
          isPrivate: true,
          updatedAt: true,
          _count: { select: { members: true } },
        },
        orderBy: { createdAt: "asc" },
        take: 100,
      });

      return {
        result: {
          items: chats.map((chat) => ({
            id: chat.id,
            name: chat.name,
            topic: chat.topic,
            type: chat.type,
            isPrivate: chat.isPrivate,
            updatedAt: chat.updatedAt,
            memberCount: chat._count.members,
          })),
        },
      };
    }

    case "messages.recent": {
      const params = input.params as { chatId: string; limit: number };
      const chat = await db.chat.findFirst({
        where: {
          id: params.chatId,
          workspaceId,
          type: { in: ["GROUP", "CHANNEL"] },
        },
        include: { members: { select: { userId: true } } },
      });

      if (!chat) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Чат не найден" });
      }

      const readable =
        chat.members.some((member) => member.userId === userId) ||
        (chat.type === "CHANNEL" && !chat.isPrivate);

      if (!readable) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к этому чату" });
      }

      const rows = await db.message.findMany({
        where: { chatId: chat.id, sentAt: { not: null }, deletedAt: null },
        include: {
          author: { select: { id: true, name: true, displayName: true, username: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: params.limit,
      });

      return {
        result: {
          chatId: chat.id,
          items: [...rows].reverse().map((message) => ({
            id: message.id,
            text: message.contentText.slice(0, 600),
            createdAt: message.createdAt,
            author: {
              id: message.authorId,
              displayName: message.author.displayName ?? message.author.name,
              username: message.author.username,
            },
          })),
        },
      };
    }

    case "storage.get": {
      const params = input.params as { key: string };
      return { result: { value: input.storage[params.key] ?? null } };
    }

    case "storage.set": {
      const params = input.params as { key: string; value: unknown };
      const written = writeMiniAppStorage(input.storage, params.key, params.value);

      if (!written.ok) {
        throw new TRPCError({ code: "BAD_REQUEST", message: written.reason });
      }

      return { result: { ok: true }, storage: written.storage };
    }
  }
}
