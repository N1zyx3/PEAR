import { z } from "zod";

import type { MessageAttachmentDto } from "./media";

/**
 * A slide deck is a message with an ordered list of image attachments. The
 * attachments are uploaded through the regular media pipeline and linked to
 * the message, so the protected `/api/media` route authorizes every slide.
 */
export const MAX_SLIDES_PER_DECK = 20;
export const MAX_SLIDE_DECK_TITLE_LENGTH = 120;

export const slideDeckInputSchema = z.object({
  title: z.string().trim().max(MAX_SLIDE_DECK_TITLE_LENGTH).nullable().optional(),
  slideAttachmentIds: z
    .array(z.uuid())
    .min(1, "Добавьте хотя бы один слайд")
    .max(MAX_SLIDES_PER_DECK, "Слишком много слайдов")
    .refine((ids) => new Set(ids).size === ids.length, "Слайды не должны повторяться"),
});

export type SlideDeckInput = z.infer<typeof slideDeckInputSchema>;

export interface SlideDto {
  id: string;
  position: number;
  caption: string | null;
  attachment: MessageAttachmentDto;
}

export interface SlideDeckDto {
  id: string;
  title: string | null;
  slides: SlideDto[];
}
