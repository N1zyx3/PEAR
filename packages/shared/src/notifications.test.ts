import { describe, expect, it } from "vitest";

import {
  buildPushPayload,
  canSendPush,
  decideNotification,
  isDndActive,
  resolveNotificationType,
} from "./notifications";

describe("resolveNotificationType", () => {
  it("prefers a direct mention over everything else", () => {
    expect(
      resolveNotificationType({
        directMention: true,
        roleMention: true,
        everyone: true,
        here: true,
        reply: true,
        directMessage: true,
      }),
    ).toBe("MENTION");
  });

  it("falls back through role, everyone, reply and DM", () => {
    const base = {
      directMention: false,
      roleMention: false,
      everyone: false,
      here: false,
      reply: false,
      directMessage: false,
    };

    expect(resolveNotificationType({ ...base, roleMention: true })).toBe("ROLE_MENTION");
    expect(resolveNotificationType({ ...base, everyone: true })).toBe("EVERYONE");
    expect(resolveNotificationType({ ...base, here: true })).toBe("HERE");
    expect(resolveNotificationType({ ...base, reply: true })).toBe("REPLY");
    expect(resolveNotificationType({ ...base, directMessage: true })).toBe("DM");
    expect(resolveNotificationType(base)).toBeNull();
  });
});

describe("decideNotification", () => {
  it("suppresses muted chats", () => {
    expect(decideNotification({ type: "MENTION", chatLevel: "MUTE" })).toEqual({
      create: false,
      reason: "muted",
    });
  });

  it("keeps mentions in mentions-only chats", () => {
    expect(decideNotification({ type: "ROLE_MENTION", chatLevel: "MENTIONS" }).create).toBe(true);
    expect(decideNotification({ type: "REPLY", chatLevel: "MENTIONS" }).create).toBe(true);
  });

  it("drops ambient messages in mentions-only chats", () => {
    expect(decideNotification({ type: "SYSTEM", chatLevel: "MENTIONS" })).toEqual({
      create: false,
      reason: "level",
    });
  });

  it("uses the account default when the chat has no override", () => {
    expect(decideNotification({ type: "SYSTEM", accountLevel: "MENTIONS" }).create).toBe(false);
    expect(decideNotification({ type: "SYSTEM", accountLevel: "ALL" }).create).toBe(true);
  });
});

describe("isDndActive", () => {
  const night = {
    startMinute: 22 * 60,
    endMinute: 8 * 60,
    timezone: "Europe/Moscow",
    enabled: true,
  };

  it("handles ranges across midnight", () => {
    expect(isDndActive({ ...night, now: new Date("2026-12-14T20:00:00.000Z") })).toBe(true); // 23:00 MSK
    expect(isDndActive({ ...night, now: new Date("2026-12-14T03:00:00.000Z") })).toBe(true); // 06:00 MSK
    expect(isDndActive({ ...night, now: new Date("2026-12-14T12:00:00.000Z") })).toBe(false); // 15:00 MSK
  });

  it("handles same-day ranges", () => {
    expect(
      isDndActive({
        enabled: true,
        startMinute: 9 * 60,
        endMinute: 18 * 60,
        timezone: "Europe/Moscow",
        now: new Date("2026-12-14T09:00:00.000Z"), // 12:00 MSK
      }),
    ).toBe(true);
    expect(
      isDndActive({
        enabled: true,
        startMinute: 9 * 60,
        endMinute: 18 * 60,
        timezone: "Europe/Moscow",
        now: new Date("2026-12-14T18:00:00.000Z"), // 21:00 MSK
      }),
    ).toBe(false);
  });

  it("is inactive when disabled or incomplete", () => {
    expect(isDndActive({ ...night, enabled: false })).toBe(false);
    expect(isDndActive({ ...night, startMinute: null })).toBe(false);
  });
});

describe("canSendPush", () => {
  it("requires an allowed notification, enabled push and no DND", () => {
    const decision = { create: true, reason: "allowed" as const };
    expect(canSendPush({ decision, dndActive: false, pushEnabled: true })).toBe(true);
    expect(canSendPush({ decision, dndActive: true, pushEnabled: true })).toBe(false);
    expect(canSendPush({ decision, dndActive: false, pushEnabled: false })).toBe(false);
    expect(
      canSendPush({
        decision: { create: false, reason: "muted" },
        dndActive: false,
        pushEnabled: true,
      }),
    ).toBe(false);
  });
});

describe("buildPushPayload", () => {
  it("builds a chat deep link and truncates the body", () => {
    const payload = buildPushPayload({
      title: "Новое упоминание",
      body: "x".repeat(400),
      chatId: "chat-1",
      messageId: "message-1",
      notificationId: "n-1",
    });

    expect(payload.url).toBe("/?chat=chat-1");
    expect(payload.body).toHaveLength(180);
    expect(payload.tag).toBe("pear-chat-1");
  });
});
