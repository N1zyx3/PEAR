import type { Prisma } from "@pear/db";
import type { SlideDeckDto } from "@pear/shared";

import { attachmentSelect, toAttachmentDto } from "./media-dto";

export const slideDeckInclude = {
  slides: {
    orderBy: { position: "asc" },
    include: { attachment: { select: attachmentSelect } },
  },
} satisfies Prisma.SlideDeckInclude;

export type SlideDeckWithSlides = Prisma.SlideDeckGetPayload<{ include: typeof slideDeckInclude }>;

export function toSlideDeckDto(deck: SlideDeckWithSlides): SlideDeckDto {
  return {
    id: deck.id,
    title: deck.title,
    slides: deck.slides
      .filter((slide) => slide.attachment.status === "READY")
      .map((slide) => ({
        id: slide.id,
        position: slide.position,
        caption: slide.caption,
        attachment: toAttachmentDto(slide.attachment),
      })),
  };
}
