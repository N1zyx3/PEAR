import { z } from "zod";

export const chatTypeSchema = z.enum(["DM", "GROUP", "CHANNEL"]);
export type ChatType = z.infer<typeof chatTypeSchema>;

export const chatRoleSchema = z.enum(["OWNER", "ADMIN", "MEMBER"]);
export type ChatRole = z.infer<typeof chatRoleSchema>;

export const chatNameSchema = z
  .string()
  .trim()
  .min(1, "Укажите название чата")
  .max(64, "Максимум 64 символа");

export const chatTopicSchema = z.string().trim().max(250, "Максимум 250 символов").nullable();

export const chatCreateInputSchema = z
  .object({
    type: z.enum(["GROUP", "CHANNEL"]),
    name: chatNameSchema,
    topic: chatTopicSchema.optional(),
    isPrivate: z.boolean().default(false),
    memberIds: z.array(z.uuid()).max(100).default([]),
  })
  .superRefine((input, ctx) => {
    if (input.type === "CHANNEL" && input.isPrivate && input.memberIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["memberIds"],
        message: "В приватный канал нужно добавить хотя бы одного участника",
      });
    }
  });

export type ChatCreateInput = z.infer<typeof chatCreateInputSchema>;

export const chatOpenDmInputSchema = z.object({ userId: z.uuid() });
export type ChatOpenDmInput = z.infer<typeof chatOpenDmInputSchema>;

export const chatUpdateInputSchema = z.object({
  chatId: z.uuid(),
  name: chatNameSchema.optional(),
  topic: chatTopicSchema.optional(),
  slowmode: z.number().int().min(0).max(21_600).optional(),
  isPrivate: z.boolean().optional(),
});

export type ChatUpdateInput = z.infer<typeof chatUpdateInputSchema>;

export const chatMemberInputSchema = z.object({
  chatId: z.uuid(),
  userId: z.uuid(),
});

export type ChatMemberInput = z.infer<typeof chatMemberInputSchema>;

export const chatMarkReadInputSchema = z.object({
  chatId: z.uuid(),
  messageId: z.uuid(),
});

export type ChatMarkReadInput = z.infer<typeof chatMarkReadInputSchema>;

export const chatNotificationLevelInputSchema = z.object({
  chatId: z.uuid(),
  level: z.enum(["ALL", "MENTIONS", "MUTE"]),
});

export type ChatNotificationLevelInput = z.infer<typeof chatNotificationLevelInputSchema>;

export const typingInputSchema = z.object({
  chatId: z.uuid(),
  isTyping: z.boolean(),
});

export type TypingInput = z.infer<typeof typingInputSchema>;

export const chatIdInputSchema = z.object({ chatId: z.uuid() });

export const chatListInputSchema = z.object({
  limit: z.number().int().min(1).max(200).default(100),
});

/** Stable key for a direct-message pair, independent of who opens it. */
export function directMessageKey(firstUserId: string, secondUserId: string): string {
  return [firstUserId, secondUserId].sort().join(":");
}
