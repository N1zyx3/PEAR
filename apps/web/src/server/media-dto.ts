import type { Prisma } from "@pear/db";
import {
  attachmentDownloadUrl,
  attachmentThumbnailUrl,
  attachmentUrl,
  attachmentWaveformUrl,
  type MessageAttachmentDto,
} from "@pear/shared";

export const attachmentSelect = {
  id: true,
  kind: true,
  mime: true,
  size: true,
  width: true,
  height: true,
  durationMs: true,
  blurhash: true,
  fileName: true,
  status: true,
  storageKey: true,
  thumbnailKey: true,
  waveformKey: true,
} as const;

export type AttachmentRow = Prisma.AttachmentGetPayload<{ select: typeof attachmentSelect }>;

export function toAttachmentDto(attachment: AttachmentRow): MessageAttachmentDto {
  return {
    id: attachment.id,
    kind: attachment.kind,
    mime: attachment.mime,
    size: attachment.size,
    width: attachment.width,
    height: attachment.height,
    durationMs: attachment.durationMs,
    blurhash: attachment.blurhash,
    fileName: attachment.fileName,
    url: attachmentUrl(attachment.id),
    thumbnailUrl: attachment.thumbnailKey ? attachmentThumbnailUrl(attachment.id) : null,
    waveformUrl: attachment.waveformKey ? attachmentWaveformUrl(attachment.id) : null,
    downloadUrl: attachmentDownloadUrl(attachment.id),
  };
}
