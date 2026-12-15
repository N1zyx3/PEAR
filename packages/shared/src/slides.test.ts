import { describe, expect, it } from "vitest";

import { messageSendInputSchema } from "./messages";
import { slideDeckInputSchema } from "./slides";

const uuid = (suffix: string) => `0198f0f0-0000-7000-8000-0000000000${suffix}`;

describe("slide decks", () => {
  it("requires unique, non-empty slides", () => {
    expect(slideDeckInputSchema.safeParse({ slideAttachmentIds: [] }).success).toBe(false);
    expect(
      slideDeckInputSchema.safeParse({ slideAttachmentIds: [uuid("01"), uuid("01")] }).success,
    ).toBe(false);
    expect(
      slideDeckInputSchema.safeParse({ slideAttachmentIds: [uuid("01"), uuid("02")] }).success,
    ).toBe(true);
  });
});

describe("rich send payloads", () => {
  const base = { chatId: uuid("01"), clientId: "client-12345678" };

  it("accepts an empty caption for a poll", () => {
    expect(
      messageSendInputSchema.safeParse({
        ...base,
        poll: { question: "Вопрос", options: ["А", "Б"] },
      }).success,
    ).toBe(true);
  });

  it("accepts a slide deck without text", () => {
    expect(
      messageSendInputSchema.safeParse({
        ...base,
        slideDeck: { slideAttachmentIds: [uuid("02")] },
      }).success,
    ).toBe(true);
  });

  it("rejects poll and slides in the same message", () => {
    expect(
      messageSendInputSchema.safeParse({
        ...base,
        poll: { question: "Вопрос", options: ["А", "Б"] },
        slideDeck: { slideAttachmentIds: [uuid("02")] },
      }).success,
    ).toBe(false);
  });
});
