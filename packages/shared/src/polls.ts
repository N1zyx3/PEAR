import { z } from "zod";

/**
 * Polls are stored next to a message (`Message.type = POLL`). Options are
 * fixed at creation time; votes are per-option rows so counts are always
 * derived from the database. Wire DTOs include voter ids so every client can
 * render "me" and per-option results without extra requests.
 */
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 10;
export const MAX_POLL_QUESTION_LENGTH = 200;
export const MAX_POLL_OPTION_LENGTH = 120;

export const pollOptionLabelSchema = z
  .string()
  .trim()
  .min(1, "Вариант не должен быть пустым")
  .max(MAX_POLL_OPTION_LENGTH, "Вариант слишком длинный");

export const pollCreateInputSchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(1, "Введите вопрос")
      .max(MAX_POLL_QUESTION_LENGTH, "Вопрос слишком длинный"),
    options: z
      .array(pollOptionLabelSchema)
      .min(MIN_POLL_OPTIONS, "Нужно минимум два варианта")
      .max(MAX_POLL_OPTIONS, "Слишком много вариантов"),
    multi: z.boolean().default(false),
    /** ISO instant; when omitted the poll stays open until it is closed. */
    closesAt: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .superRefine((input, ctx) => {
    const seen = new Set<string>();
    input.options.forEach((label, index) => {
      const key = label.toLocaleLowerCase("ru");
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["options", index],
          message: "Варианты не должны повторяться",
        });
      }
      seen.add(key);
    });
  });

export type PollCreateInput = z.infer<typeof pollCreateInputSchema>;

export const pollVoteInputSchema = z.object({
  messageId: z.uuid(),
  optionIds: z
    .array(z.uuid())
    .min(1, "Выберите вариант")
    .max(MAX_POLL_OPTIONS, "Слишком много вариантов"),
});

export type PollVoteInput = z.infer<typeof pollVoteInputSchema>;

export const pollCloseInputSchema = z.object({ messageId: z.uuid() });

export type PollCloseInput = z.infer<typeof pollCloseInputSchema>;

export interface PollOptionDto {
  id: string;
  label: string;
  position: number;
  votes: number;
  voterIds: string[];
}

export interface PollDto {
  id: string;
  messageId: string;
  question: string;
  multi: boolean;
  closesAt: string | null;
  closedAt: string | null;
  options: PollOptionDto[];
  /** Distinct users who voted for at least one option. */
  totalVotes: number;
}

export function isPollClosed(
  poll: Pick<PollDto, "closesAt" | "closedAt">,
  now: Date = new Date(),
): boolean {
  if (poll.closedAt) {
    return true;
  }

  return poll.closesAt ? new Date(poll.closesAt).getTime() <= now.getTime() : false;
}

/** Distinct voter count, so a multi-choice vote counts the person once. */
export function pollTotalVotes(options: readonly Pick<PollOptionDto, "voterIds">[]): number {
  const voters = new Set<string>();
  for (const option of options) {
    for (const userId of option.voterIds) {
      voters.add(userId);
    }
  }
  return voters.size;
}

export function pollOptionPercent(votes: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.round((votes / total) * 100);
}
