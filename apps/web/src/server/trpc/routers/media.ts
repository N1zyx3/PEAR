import { randomUUID } from "node:crypto";

import { TRPCError } from "@trpc/server";
import { getServerEnv, hasPermission, isAllowedMediaMime, normalizeMime } from "@pear/shared";
import {
  mediaCancelInputSchema,
  mediaCompleteInputSchema,
  mediaDownloadInputSchema,
  mediaUploadInputSchema,
} from "@pear/shared";

import {
  canReadChat,
  channelPermissions,
  loadChat,
  requireChatMembership,
} from "../../chat-access";
import { cleanupOrphanAttachments } from "../../media-cleanup";
import { enforceRateLimit } from "../../rate-limit";
import { toAttachmentDto } from "../../media-dto";
import {
  limitForKind,
  pendingObjectKey,
  processAttachment,
  sanitizeFileName,
} from "../../media-processing";
import {
  createPresignedDownload,
  createPresignedUpload,
  deleteObjects,
  headObject,
} from "../../media-storage";
import { protectedProcedure, router } from "../trpc";

async function loadOwnAttachment(
  db: Parameters<typeof cleanupOrphanAttachments>[0],
  attachmentId: string,
  userId: string,
) {
  const attachment = await db.attachment.findFirst({
    where: { id: attachmentId, uploaderId: userId },
  });

  if (!attachment) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Вложение не найдено" });
  }

  return attachment;
}

export const mediaRouter = router({
  createUpload: protectedProcedure
    .input(mediaUploadInputSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const chat = await loadChat(ctx.db, input.chatId, ctx.membership.workspaceId);
      requireChatMembership(chat, userId);

      const effective = channelPermissions(
        ctx.actor,
        ctx.membership.roles.map(({ role }) => role.id),
        chat,
      );
      if (!effective.has("attach_files")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нет права прикреплять файлы" });
      }

      await enforceRateLimit({
        scope: "media.createUpload",
        identifier: userId,
        limit: 60,
        windowSeconds: 60,
      });

      if (chat.archivedAt) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Чат заархивирован" });
      }

      const mime = normalizeMime(input.mime);
      if (!isAllowedMediaMime(input.kind, mime)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Тип файла не поддерживается для «${input.kind}»`,
        });
      }

      const limit = limitForKind(input.kind);
      if (input.size > limit) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Файл больше допустимых ${Math.round(limit / 1024 / 1024)} МБ`,
        });
      }

      const env = getServerEnv();
      const fileName = sanitizeFileName(input.fileName);
      const storageKey = pendingObjectKey(randomUUID().replace(/-/g, ""), mime, fileName);

      const attachment = await ctx.db.attachment.create({
        data: {
          uploaderId: userId,
          kind: input.kind,
          mime,
          fileName,
          size: input.size,
          storageKey,
          status: "PENDING",
        },
      });

      const uploadUrl = await createPresignedUpload({
        key: storageKey,
        mime,
        expiresInSeconds: env.MEDIA_PRESIGN_TTL_SECONDS,
      });

      return {
        attachmentId: attachment.id,
        uploadUrl,
        method: "PUT" as const,
        headers: { "content-type": mime },
        expiresAt: new Date(Date.now() + env.MEDIA_PRESIGN_TTL_SECONDS * 1000).toISOString(),
      };
    }),

  completeUpload: protectedProcedure
    .input(mediaCompleteInputSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const attachment = await loadOwnAttachment(ctx.db, input.attachmentId, userId);

      if (attachment.status === "READY") {
        return toAttachmentDto(attachment);
      }

      if (attachment.status === "FAILED") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Вложение не прошло обработку; загрузите файл заново",
        });
      }

      const head = await headObject(attachment.storageKey);
      if (!head || head.size === 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Файл не найден в хранилище. Загрузите его заново",
        });
      }

      const limit = limitForKind(attachment.kind);
      if (head.size > limit) {
        await deleteObjects([attachment.storageKey]);
        await ctx.db.attachment.update({
          where: { id: attachment.id },
          data: { status: "FAILED" },
        });
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Файл превышает допустимый размер",
        });
      }

      const alreadyStored = head.size === attachment.size;
      const updated = await processAttachment(ctx.db, {
        ...attachment,
        size: alreadyStored ? attachment.size : head.size,
      });

      return toAttachmentDto(updated);
    }),

  cancelUpload: protectedProcedure
    .input(mediaCancelInputSchema)
    .mutation(async ({ ctx, input }) => {
      const attachment = await loadOwnAttachment(ctx.db, input.attachmentId, ctx.session.user.id);

      if (attachment.messageId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Вложение уже прикреплено к сообщению",
        });
      }

      await deleteObjects([attachment.storageKey, attachment.thumbnailKey, attachment.waveformKey]);
      await ctx.db.attachment.delete({ where: { id: attachment.id } });

      return { cancelled: true };
    }),

  downloadUrl: protectedProcedure.input(mediaDownloadInputSchema).query(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const attachment = await ctx.db.attachment.findUnique({
      where: { id: input.attachmentId },
      include: {
        message: { select: { chatId: true } },
      },
    });

    if (!attachment) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Вложение не найдено" });
    }

    if (attachment.uploaderId !== userId) {
      if (!attachment.message || attachment.status !== "READY") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к файлу" });
      }

      const chat = await loadChat(ctx.db, attachment.message.chatId, ctx.membership.workspaceId);

      if (!canReadChat(chat, userId)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к файлу" });
      }
    }

    const url = await createPresignedDownload({
      key: attachment.storageKey,
      fileName: attachment.fileName,
      expiresInSeconds: getServerEnv().MEDIA_PRESIGN_TTL_SECONDS,
    });

    return { url };
  }),

  cleanupOrphans: protectedProcedure.mutation(async ({ ctx }) => {
    if (!hasPermission(ctx.actor, "manage_workspace")) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Недостаточно прав" });
    }

    return cleanupOrphanAttachments(ctx.db);
  }),
});
