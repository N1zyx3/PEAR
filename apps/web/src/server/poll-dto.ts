import type { Prisma } from "@pear/db";
import { pollTotalVotes, type PollDto } from "@pear/shared";

export const pollInclude = {
  options: {
    orderBy: { position: "asc" },
    include: { votes: { select: { userId: true } } },
  },
} satisfies Prisma.PollInclude;

export type PollWithOptions = Prisma.PollGetPayload<{ include: typeof pollInclude }>;

export function toPollDto(poll: PollWithOptions): PollDto {
  const options = poll.options.map((option) => ({
    id: option.id,
    label: option.label,
    position: option.position,
    votes: option.votes.length,
    voterIds: option.votes.map((vote) => vote.userId),
  }));

  return {
    id: poll.id,
    messageId: poll.messageId,
    question: poll.question,
    multi: poll.multi,
    closesAt: poll.closesAt?.toISOString() ?? null,
    closedAt: poll.closedAt?.toISOString() ?? null,
    options,
    totalVotes: pollTotalVotes(options),
  };
}
