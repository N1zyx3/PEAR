import { randomBytes } from "node:crypto";

import { getPrisma, type Prisma } from "@pear/db";

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Human-friendly code without ambiguous characters (no O/0, I/1). */
export function generateInviteCode(length = 10): string {
  const bytes = randomBytes(length);
  let code = "";

  for (const byte of bytes) {
    code += INVITE_ALPHABET[byte % INVITE_ALPHABET.length];
  }

  return code;
}

export interface InviteStatus {
  id: string;
  code: string;
  roleId: string | null;
  roleName: string | null;
  maxUses: number;
  uses: number;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  valid: boolean;
  reason?: "revoked" | "expired" | "exhausted";
}

export function inviteValidity(invite: {
  revokedAt: Date | null;
  expiresAt: Date | null;
  uses: number;
  maxUses: number;
}): InviteStatus["reason"] | null {
  if (invite.revokedAt) {
    return "revoked";
  }

  if (invite.expiresAt && invite.expiresAt.getTime() <= Date.now()) {
    return "expired";
  }

  if (invite.uses >= invite.maxUses) {
    return "exhausted";
  }

  return null;
}

export async function findInvite(code: string): Promise<InviteStatus | null> {
  const invite = await getPrisma().invite.findUnique({
    where: { code: code.toUpperCase() },
    include: { role: { select: { name: true } } },
  });

  if (!invite) {
    return null;
  }

  const reason = inviteValidity(invite);

  return {
    id: invite.id,
    code: invite.code,
    roleId: invite.roleId,
    roleName: invite.role?.name ?? null,
    maxUses: invite.maxUses,
    uses: invite.uses,
    expiresAt: invite.expiresAt,
    revokedAt: invite.revokedAt,
    createdAt: invite.createdAt,
    valid: reason === null,
    ...(reason ? { reason } : {}),
  };
}

export interface InvitePreview {
  workspaceName: string;
  roleName: string | null;
  expiresAt: Date | null;
  usesLeft: number;
}

export async function previewInvite(code: string): Promise<InvitePreview | null> {
  const invite = await findInvite(code);

  if (!invite || !invite.valid) {
    return null;
  }

  const workspace = await getPrisma().workspace.findFirst({
    select: { name: true },
    orderBy: { createdAt: "asc" },
  });

  return {
    workspaceName: workspace?.name ?? "Г.Р.У.Ш.А.",
    roleName: invite.roleName,
    expiresAt: invite.expiresAt,
    usesLeft: invite.maxUses - invite.uses,
  };
}

/**
 * Consumes one use atomically. Returns false when the invite became invalid
 * between validation and registration (revoked, expired or exhausted).
 */
export async function consumeInvite(tx: Prisma.TransactionClient, code: string): Promise<boolean> {
  const invite = await tx.invite.findUnique({ where: { code: code.toUpperCase() } });

  if (!invite || inviteValidity(invite) !== null) {
    return false;
  }

  const result = await tx.invite.updateMany({
    where: { id: invite.id, uses: invite.uses, revokedAt: null },
    data: { uses: { increment: 1 } },
  });

  return result.count === 1;
}
