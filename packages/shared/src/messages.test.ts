import { describe, expect, it } from "vitest";

import {
  calculateUnreadCount,
  extractMessageMentions,
  messageContentSchema,
  messageContentToText,
  messagePreview,
  messageSendInputSchema,
  searchMessagesInputSchema,
  type MessageContent,
} from "./messages";

const content = (nodes: MessageContent) => nodes;

describe("message AST", () => {
  it("serializes text nodes into plain text", () => {
    expect(
      messageContentToText(
        content([
          { type: "text", text: "Привет, " },
          { type: "mention", kind: "user", userId: "0198f0f0-0000-7000-8000-000000000001" },
          { type: "text", text: "! Как дела?" },
        ]),
      ),
    ).toBe("Привет, ! Как дела?");
  });

  it("rejects empty and whitespace-only messages", () => {
    expect(messageContentSchema.safeParse([]).success).toBe(false);
    expect(messageContentSchema.safeParse([{ type: "text", text: "   " }]).success).toBe(false);
  });

  it("allows a message made only of a mention", () => {
    expect(messageContentSchema.safeParse([{ type: "mention", kind: "everyone" }]).success).toBe(
      true,
    );
  });

  it("rejects oversized content", () => {
    expect(messageContentSchema.safeParse([{ type: "text", text: "а".repeat(4001) }]).success).toBe(
      false,
    );
  });

  it("deduplicates mentions and preserves order", () => {
    const mentions = extractMessageMentions(
      content([
        { type: "mention", kind: "role", roleId: "0198f0f0-0000-7000-8000-000000000002" },
        { type: "mention", kind: "user", userId: "0198f0f0-0000-7000-8000-000000000001" },
        { type: "mention", kind: "role", roleId: "0198f0f0-0000-7000-8000-000000000002" },
        { type: "mention", kind: "here" },
        { type: "mention", kind: "here" },
      ]),
    );

    expect(mentions).toEqual([
      { type: "ROLE", roleId: "0198f0f0-0000-7000-8000-000000000002" },
      { type: "USER", userId: "0198f0f0-0000-7000-8000-000000000001" },
      { type: "HERE" },
    ]);
  });

  it("allows an attachment-only message", () => {
    const result = messageSendInputSchema.safeParse({
      chatId: "0198f0f0-0000-7000-8000-000000000001",
      clientId: "client-12345678",
      content: [],
      attachmentIds: ["0198f0f0-0000-7000-8000-000000000002"],
    });

    expect(result.success).toBe(true);
  });

  it("rejects an empty message without attachments", () => {
    const result = messageSendInputSchema.safeParse({
      chatId: "0198f0f0-0000-7000-8000-000000000001",
      clientId: "client-12345678",
      content: [],
      attachmentIds: [],
    });

    expect(result.success).toBe(false);
  });

  it("builds a single-line preview", () => {
    expect(
      messagePreview(
        content([
          { type: "text", text: "Первая строка\n\nвторая строка" },
          { type: "mention", kind: "user", userId: "0198f0f0-0000-7000-8000-000000000001" },
        ]),
        20,
      ),
    ).toBe("Первая строка втора…");
  });
});

describe("unread counter", () => {
  const base = new Date("2026-12-13T10:00:00Z");

  it("counts messages newer than the last read mark", () => {
    expect(
      calculateUnreadCount(
        [
          { createdAt: "2026-12-13T09:00:00Z" },
          { createdAt: "2026-12-13T11:00:00Z" },
          { createdAt: "2026-12-13T12:00:00Z" },
        ],
        base,
      ),
    ).toBe(2);
  });

  it("never counts the viewer's own messages", () => {
    expect(
      calculateUnreadCount(
        [
          { createdAt: "2026-12-13T11:00:00Z", authorId: "me" },
          { createdAt: "2026-12-13T11:30:00Z", authorId: "other" },
        ],
        base,
        "me",
      ),
    ).toBe(1);
  });

  it("treats a missing read mark as everything unread", () => {
    expect(calculateUnreadCount([{ createdAt: "2026-12-13T11:00:00Z" }], null)).toBe(1);
  });
});

describe("message search filters", () => {
  it("accepts a bounded period and attachment filter", () => {
    const result = searchMessagesInputSchema.parse({
      query: "�����",
      since: "2026-12-01T00:00:00Z",
      until: "2026-12-31T23:59:59Z",
      hasAttachments: true,
    });

    expect(result.hasAttachments).toBe(true);
    expect(result.limit).toBe(25);
  });

  it("rejects an inverted period", () => {
    const result = searchMessagesInputSchema.safeParse({
      query: "�����",
      since: "2026-12-31T00:00:00Z",
      until: "2026-12-01T00:00:00Z",
    });

    expect(result.success).toBe(false);
  });

  it("compares instants across offsets", () => {
    const result = searchMessagesInputSchema.safeParse({
      query: "�����",
      since: "2026-12-01T12:00:00+03:00",
      until: "2026-12-01T10:00:00Z",
    });

    expect(result.success).toBe(true);
  });
});
