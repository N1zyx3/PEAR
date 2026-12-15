import { describe, expect, it } from "vitest";

import {
  isPollClosed,
  pollCreateInputSchema,
  pollOptionPercent,
  pollTotalVotes,
  pollVoteInputSchema,
  type PollDto,
} from "./polls";

describe("poll input", () => {
  it("accepts a valid poll", () => {
    expect(
      pollCreateInputSchema.safeParse({
        question: "Куда идём?",
        options: ["В парк", "В кино"],
      }).success,
    ).toBe(true);
  });

  it("requires at least two distinct options", () => {
    expect(pollCreateInputSchema.safeParse({ question: "Вопрос", options: ["Один"] }).success).toBe(
      false,
    );

    expect(
      pollCreateInputSchema.safeParse({
        question: "Вопрос",
        options: ["Да", "да"],
      }).success,
    ).toBe(false);
  });

  it("validates vote payloads", () => {
    const base = { messageId: "0198f0f0-0000-7000-8000-000000000001" };
    expect(pollVoteInputSchema.safeParse({ ...base, optionIds: [] }).success).toBe(false);
    expect(
      pollVoteInputSchema.safeParse({
        ...base,
        optionIds: ["0198f0f0-0000-7000-8000-000000000002"],
      }).success,
    ).toBe(true);
  });
});

describe("poll results", () => {
  const poll: PollDto = {
    id: "poll",
    messageId: "message",
    question: "Вопрос",
    multi: true,
    closesAt: null,
    closedAt: null,
    options: [
      { id: "a", label: "A", position: 0, votes: 2, voterIds: ["u1", "u2"] },
      { id: "b", label: "B", position: 1, votes: 1, voterIds: ["u1"] },
    ],
    totalVotes: 2,
  };

  it("counts multi-choice voters once", () => {
    expect(pollTotalVotes(poll.options)).toBe(2);
  });

  it("computes option percentages and guards division by zero", () => {
    expect(pollOptionPercent(2, 2)).toBe(100);
    expect(pollOptionPercent(0, 0)).toBe(0);
  });

  it("closes by explicit timestamp or schedule", () => {
    expect(isPollClosed(poll)).toBe(false);
    expect(isPollClosed({ ...poll, closedAt: "2026-12-10T00:00:00.000Z" })).toBe(true);
    expect(
      isPollClosed(
        { ...poll, closesAt: "2026-12-14T00:00:00.000Z" },
        new Date("2026-12-15T00:00:00.000Z"),
      ),
    ).toBe(true);
  });
});
