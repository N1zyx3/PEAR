import { TRPCError } from "@trpc/server";
import type { PrismaClient } from "@pear/db";
import {
  collectPermissions,
  PERMISSIONS,
  resolveChannelPermissions,
  type ActorLike,
  type Permission,
} from "@pear/shared";

import { chatDetailInclude, type ChatWithDetail } from "./chat-dto";

export async function loadChat(
  db: PrismaClient,
  chatId: string,
  workspaceId: string,
): Promise<ChatWithDetail> {
  const chat = await db.chat.findFirst({
    where: { id: chatId, workspaceId },
    include: chatDetailInclude,
  });

  if (!chat) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Чат не найден" });
  }

  return chat;
}

/** Public channels are readable by every workspace member; others need membership. */
export function canReadChat(chat: ChatWithDetail, userId: string): boolean {
  return (
    chat.members.some((member) => member.userId === userId) ||
    (chat.type === "CHANNEL" && !chat.isPrivate)
  );
}

/**
 * Workspace permissions reduced/extended by per-channel role overrides. The
 * workspace owner bypasses overrides so a misconfigured deny can never lock
 * them out of their own installation.
 */
export function channelPermissions(
  actor: ActorLike,
  roleIds: Iterable<string>,
  chat: Pick<ChatWithDetail, "overrides">,
): Set<Permission> {
  if (actor.isOwner) {
    return new Set(PERMISSIONS);
  }

  return resolveChannelPermissions([...collectPermissions(actor.roles)], roleIds, chat.overrides);
}

export function chatMembership(chat: ChatWithDetail, userId: string) {
  return chat.members.find((member) => member.userId === userId) ?? null;
}

export function requireChatMembership(chat: ChatWithDetail, userId: string) {
  const membership = chatMembership(chat, userId);

  if (!membership) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Вы не состоите в этом чате" });
  }

  return membership;
}
