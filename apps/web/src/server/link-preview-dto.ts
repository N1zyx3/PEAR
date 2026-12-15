import type { Prisma } from "@pear/db";
import { linkPreviewImageUrl, type LinkPreviewDto } from "@pear/shared";

export const linkPreviewSelect = {
  id: true,
  url: true,
  title: true,
  description: true,
  siteName: true,
  imageKey: true,
  status: true,
} as const;

export type LinkPreviewRow = Prisma.LinkPreviewGetPayload<{ select: typeof linkPreviewSelect }>;

/** Pending/failed previews are invisible to clients until the worker finishes. */
export function toLinkPreviewDto(preview: LinkPreviewRow | null): LinkPreviewDto | null {
  if (!preview || preview.status !== "READY") {
    return null;
  }

  return {
    id: preview.id,
    url: preview.url,
    title: preview.title,
    description: preview.description,
    siteName: preview.siteName,
    imageUrl: preview.imageKey ? linkPreviewImageUrl(preview.id) : null,
  };
}
