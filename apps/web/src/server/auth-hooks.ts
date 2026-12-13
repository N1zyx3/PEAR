import { getPrisma, type Prisma } from "@pear/db";
import { DEFAULT_MEMBER_PERMISSIONS, OWNER_PERMISSIONS } from "@pear/shared";
import { APIError } from "better-auth/api";

import { AuditAction, writeAudit } from "./audit";
import { consumeInvite, findInvite, inviteValidity } from "./invites";
import { DEFAULT_ROLE_NAME, OWNER_ROLE_NAME, WORKSPACE_NAME, WORKSPACE_SLUG } from "./roles";

export const INVITE_HEADER = "x-pear-invite-code";

const OWNER_ROLE_POSITION = 100;
const DEFAULT_ROLE_POSITION = 0;

interface HookUser {
  id: string;
  name: string;
  username?: string | null;
  displayName?: string | null;
}

/** Reads the invite code that our register route forwards as an extra header. */
function inviteCodeFromContext(context: unknown): string | null {
  if (!context || typeof context !== "object") {
    return null;
  }

  const headers = (context as { headers?: unknown }).headers;

  if (headers instanceof Headers) {
    return headers.get(INVITE_HEADER);
  }

  if (headers && typeof headers === "object") {
    const record = headers as Record<string, string | string[] | undefined>;
    const value = record[INVITE_HEADER] ?? record[INVITE_HEADER.toLowerCase()];

    if (Array.isArray(value)) {
      return value[0] ?? null;
    }

    return value ?? null;
  }

  return null;
}

/**
 * Sign-up gate. The very first account bootstraps the workspace; every later
 * account must present a valid invite code. Better Auth's public
 * `/sign-up/email` endpoint goes through the same hook, so hiding the form is
 * not what protects registration.
 */
export async function guardUserCreation(_user: HookUser, context: unknown): Promise<void> {
  const db = getPrisma();
  const totalUsers = await db.user.count();

  if (totalUsers === 0) {
    return;
  }

  const code = inviteCodeFromContext(context);

  if (!code) {
    throw new APIError("BAD_REQUEST", {
      message: "Регистрация доступна только по инвайту",
      code: "INVITE_REQUIRED",
    });
  }

  const invite = await findInvite(code);

  if (!invite || !invite.valid) {
    throw new APIError("BAD_REQUEST", {
      message: "Инвайт недействителен, истёк или уже использован",
      code: "INVALID_INVITE",
    });
  }
}

async function ensureRole(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  data: {
    name: string;
    color: string;
    position: number;
    permissions: string[];
    isDefault: boolean;
    isMentionable: boolean;
  },
) {
  const existing = await tx.role.findUnique({
    where: { workspaceId_name: { workspaceId, name: data.name } },
  });

  if (existing) {
    return existing;
  }

  return tx.role.create({ data: { workspaceId, ...data } });
}

/**
 * Runs after Better Auth inserts the user. Creates the workspace on first
 * sign-up or joins the user to the existing one via the invite's role. If this
 * fails, the freshly created user is removed so a half-registered account
 * cannot sign in.
 */
export async function afterUserCreated(user: HookUser, context: unknown): Promise<void> {
  const db = getPrisma();

  try {
    await db.$transaction(async (tx) => {
      const totalUsers = await tx.user.count();
      const isFirstUser = totalUsers === 1;

      let workspace = await tx.workspace.findFirst({
        orderBy: { createdAt: "asc" },
      });

      if (!workspace) {
        if (!isFirstUser) {
          throw new APIError("BAD_REQUEST", {
            message: "Рабочее пространство не инициализировано",
            code: "WORKSPACE_MISSING",
          });
        }

        workspace = await tx.workspace.create({
          data: {
            name: WORKSPACE_NAME,
            slug: WORKSPACE_SLUG,
            ownerId: user.id,
          },
        });

        await writeAudit(tx, {
          actorId: user.id,
          action: AuditAction.WorkspaceCreated,
          targetType: "workspace",
          targetId: workspace.id,
          metadata: { name: workspace.name },
        });
      }

      const ownerRole = await ensureRole(tx, workspace.id, {
        name: OWNER_ROLE_NAME,
        color: "#ffb000",
        position: OWNER_ROLE_POSITION,
        permissions: [...OWNER_PERMISSIONS],
        isDefault: false,
        isMentionable: false,
      });

      const defaultRole = await ensureRole(tx, workspace.id, {
        name: DEFAULT_ROLE_NAME,
        color: "#78a26f",
        position: DEFAULT_ROLE_POSITION,
        permissions: [...DEFAULT_MEMBER_PERMISSIONS],
        isDefault: true,
        isMentionable: true,
      });

      if (isFirstUser) {
        const membership = await tx.membership.create({
          data: { workspaceId: workspace.id, userId: user.id, isOwner: true },
        });

        await tx.memberRole.create({
          data: { membershipId: membership.id, roleId: ownerRole.id },
        });

        await writeAudit(tx, {
          actorId: user.id,
          action: AuditAction.UserJoined,
          targetType: "user",
          targetId: user.id,
          metadata: { role: OWNER_ROLE_NAME },
        });

        return;
      }

      const code = inviteCodeFromContext(context);

      if (!code) {
        throw new APIError("BAD_REQUEST", {
          message: "Регистрация доступна только по инвайту",
          code: "INVITE_REQUIRED",
        });
      }

      const invite = await tx.invite.findUnique({
        where: { code: code.toUpperCase() },
      });

      if (!invite || inviteValidity(invite) !== null) {
        throw new APIError("BAD_REQUEST", {
          message: "Инвайт недействителен, истёк или уже использован",
          code: "INVALID_INVITE",
        });
      }

      const consumed = await consumeInvite(tx, code);

      if (!consumed) {
        throw new APIError("BAD_REQUEST", {
          message: "Инвайт уже использован",
          code: "INVALID_INVITE",
        });
      }

      const membership = await tx.membership.create({
        data: { workspaceId: workspace.id, userId: user.id },
      });

      await tx.memberRole.create({
        data: { membershipId: membership.id, roleId: invite.roleId ?? defaultRole.id },
      });

      await writeAudit(tx, {
        actorId: user.id,
        action: AuditAction.UserJoined,
        targetType: "user",
        targetId: user.id,
        metadata: { inviteCode: code.toUpperCase() },
      });
    });
  } catch (error) {
    await db.user.delete({ where: { id: user.id } }).catch(() => undefined);

    if (error instanceof APIError) {
      throw error;
    }

    throw new APIError("INTERNAL_SERVER_ERROR", {
      message: "Не удалось завершить регистрацию",
      code: "REGISTRATION_FAILED",
    });
  }
}

/** Banned accounts cannot mint new sessions. */
export async function guardSessionCreation(session: { userId: string }): Promise<void> {
  const user = await getPrisma().user.findUnique({
    where: { id: session.userId },
    select: { bannedAt: true, banReason: true },
  });

  if (user?.bannedAt) {
    throw new APIError("FORBIDDEN", {
      message: user.banReason
        ? `Учётная запись заблокирована: ${user.banReason}`
        : "Учётная запись заблокирована",
      code: "USER_BANNED",
    });
  }
}
