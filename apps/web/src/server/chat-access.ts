import { TRPCError } from "@trpc/server";
import type { PrismaClient } from "@pear/db";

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
