import { getPrisma, type Prisma, type PrismaClient } from "@pear/db";

export const AuditAction = {
  WorkspaceCreated: "workspace.created",
  WorkspaceUpdated: "workspace.updated",
  UserJoined: "user.joined",
  InviteCreated: "invite.created",
  InviteRevoked: "invite.revoked",
  RoleCreated: "role.created",
  RoleUpdated: "role.updated",
  RoleDeleted: "role.deleted",
  MemberRolesChanged: "member.roles_changed",
  MemberRemoved: "member.removed",
  SessionRevoked: "session.revoked",
  ChatCreated: "chat.created",
  ChatUpdated: "chat.updated",
  ChatMemberAdded: "chat.member_added",
  ChatMemberRemoved: "chat.member_removed",
  MemberBanned: "member.banned",
  MemberUnbanned: "member.unbanned",
  ChannelOverrideUpdated: "channel.override_updated",
  ChannelOverrideDeleted: "channel.override_deleted",
  ChannelArchived: "channel.archived",
  ChannelRestored: "channel.restored",
  MiniAppInstalled: "mini_app.installed",
  MiniAppUpdated: "mini_app.updated",
  MiniAppUninstalled: "mini_app.uninstalled",
} as const;

export type AuditActionName = (typeof AuditAction)[keyof typeof AuditAction];

type AuditWriter = Pick<PrismaClient | Prisma.TransactionClient, "auditLog">;

export interface AuditEntry {
  actorId?: string | null;
  action: AuditActionName;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonValue;
  ip?: string | null;
}

/**
 * Audit rows are written in the same transaction as the change they describe,
 * so a failed mutation never leaves a misleading log entry.
 */
export async function writeAudit(db: AuditWriter, entry: AuditEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      metadata: entry.metadata ?? {},
      ip: entry.ip ?? null,
    },
  });
}

export interface AuditLogRecord {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: unknown;
  ip: string | null;
  createdAt: Date;
  actor: {
    id: string;
    username: string | null;
    displayName: string | null;
    image: string | null;
  } | null;
}

export async function listAuditLogs(input: {
  cursor?: string;
  limit: number;
  action?: string;
}): Promise<{ items: AuditLogRecord[]; nextCursor: string | null }> {
  const db = getPrisma();
  const rows = await db.auditLog.findMany({
    where: input.action ? { action: input.action } : undefined,
    include: {
      actor: {
        select: { id: true, username: true, displayName: true, image: true },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: input.limit + 1,
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
  });

  const hasMore = rows.length > input.limit;
  const items = hasMore ? rows.slice(0, input.limit) : rows;

  return {
    items,
    nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
  };
}
