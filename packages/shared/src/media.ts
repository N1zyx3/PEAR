import { z } from "zod";

/**
 * Media contracts shared by the web app, API route and client compositor.
 *
 * The server remains the source of truth: limits and MIME checks below are
 * useful for early client feedback, but every upload is re-validated against
 * the real object (size + magic bytes) when it is completed.
 */
export const MEDIA_KINDS = ["IMAGE", "VIDEO", "AUDIO", "VOICE", "FILE"] as const;

export const mediaKindSchema = z.enum(MEDIA_KINDS);
export type MediaKind = z.infer<typeof mediaKindSchema>;

export const MAX_ATTACHMENTS_PER_MESSAGE = 10;
export const MAX_MEDIA_FILENAME_LENGTH = 180;

/** Default limits in bytes. The server may tighten these through env. */
export const MEDIA_SIZE_LIMITS: Record<MediaKind, number> = {
  IMAGE: 20 * 1024 * 1024,
  VIDEO: 250 * 1024 * 1024,
  AUDIO: 50 * 1024 * 1024,
  VOICE: 50 * 1024 * 1024,
  FILE: 100 * 1024 * 1024,
};

export const MEDIA_KIND_LABELS: Record<MediaKind, string> = {
  IMAGE: "Фото",
  VIDEO: "Видео",
  AUDIO: "Аудио",
  VOICE: "Голосовое",
  FILE: "Файл",
};

/**
 * MIME types that must never be served inline or stored as chat media:
 * active content could execute in the app origin.
 */
const FORBIDDEN_MIME_TYPES = new Set([
  "image/svg+xml",
  "text/html",
  "application/xhtml+xml",
  "application/javascript",
  "text/javascript",
  "application/x-javascript",
  "application/x-msdownload",
  "application/x-dosexec",
  "application/x-sh",
  "application/x-bat",
]);

export function normalizeMime(value: string): string {
  return value.split(";")[0]?.trim().toLowerCase() ?? "";
}

export function isForbiddenMediaMime(mime: string): boolean {
  return FORBIDDEN_MIME_TYPES.has(normalizeMime(mime));
}

export function isAllowedMediaMime(kind: MediaKind, mime: string): boolean {
  const normalized = normalizeMime(mime);

  if (!normalized || isForbiddenMediaMime(normalized)) {
    return false;
  }

  if (kind === "IMAGE") {
    return normalized.startsWith("image/");
  }

  if (kind === "VIDEO") {
    return normalized.startsWith("video/");
  }

  if (kind === "AUDIO") {
    return normalized.startsWith("audio/");
  }

  if (kind === "VOICE") {
    // MediaRecorder may report an audio-only WebM/OGG stream as video/*.
    return (
      normalized.startsWith("audio/") ||
      normalized === "video/webm" ||
      normalized === "video/ogg" ||
      normalized === "video/mp4" ||
      normalized === "application/ogg"
    );
  }

  return true;
}

export function mediaLimitBytes(kind: MediaKind, limits = MEDIA_SIZE_LIMITS): number {
  return limits[kind];
}

export function formatMediaSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} Б`;
  }

  const units = ["КБ", "МБ", "ГБ"];
  let value = bytes / 1024;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function inferMediaKind(mime: string): MediaKind {
  const normalized = normalizeMime(mime);

  if (normalized.startsWith("image/")) {
    return "IMAGE";
  }
  if (normalized.startsWith("video/")) {
    return "VIDEO";
  }
  if (normalized.startsWith("audio/")) {
    return "AUDIO";
  }

  return "FILE";
}

export const mediaUploadInputSchema = z.object({
  chatId: z.uuid(),
  kind: mediaKindSchema,
  mime: z.string().trim().min(1, "Не указан MIME-тип").max(200),
  size: z
    .number()
    .int()
    .min(1, "Файл пуст")
    .max(2 * 1024 * 1024 * 1024),
  fileName: z.string().trim().min(1).max(MAX_MEDIA_FILENAME_LENGTH).optional(),
});

export type MediaUploadInput = z.infer<typeof mediaUploadInputSchema>;

export const mediaCompleteInputSchema = z.object({ attachmentId: z.uuid() });
export type MediaCompleteInput = z.infer<typeof mediaCompleteInputSchema>;

export const mediaCancelInputSchema = z.object({ attachmentId: z.uuid() });
export type MediaCancelInput = z.infer<typeof mediaCancelInputSchema>;

export const mediaAttachmentIdsSchema = z
  .array(z.uuid())
  .max(MAX_ATTACHMENTS_PER_MESSAGE, "Слишком много вложений")
  .default([]);

export const mediaDownloadInputSchema = z.object({ attachmentId: z.uuid() });
export type MediaDownloadInput = z.infer<typeof mediaDownloadInputSchema>;

export interface MessageAttachmentDto {
  id: string;
  kind: MediaKind;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  blurhash: string | null;
  fileName: string | null;
  url: string;
  thumbnailUrl: string | null;
  waveformUrl: string | null;
  downloadUrl: string;
}

export interface MediaUploadTicketDto {
  attachmentId: string;
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: string;
}

export function attachmentUrl(attachmentId: string): string {
  return `/api/media/${attachmentId}`;
}

export function attachmentThumbnailUrl(attachmentId: string): string {
  return `/api/media/${attachmentId}?variant=thumb`;
}

export function attachmentWaveformUrl(attachmentId: string): string {
  return `/api/media/${attachmentId}?variant=waveform`;
}

export function attachmentDownloadUrl(attachmentId: string): string {
  return `/api/media/${attachmentId}?download=1`;
}

export function attachmentDisplayName(
  attachment: Pick<MessageAttachmentDto, "kind" | "fileName">,
): string {
  return attachment.fileName?.trim() || MEDIA_KIND_LABELS[attachment.kind];
}

/** Plain-text preview for chats and replies when a message has no text. */
export function attachmentPreviewLabel(
  attachments: readonly Pick<MessageAttachmentDto, "kind">[],
): string {
  if (attachments.length === 0) {
    return "";
  }

  if (attachments.length === 1) {
    return MEDIA_KIND_LABELS[attachments[0]!.kind];
  }

  return `${MEDIA_KIND_LABELS[attachments[0]!.kind]} +${attachments.length - 1}`;
}
