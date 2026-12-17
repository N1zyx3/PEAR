import { describe, expect, it } from "vitest";

import {
  BUILT_IN_MINI_APPS,
  hasMiniAppScopes,
  jsonByteSize,
  MINI_APP_CHANNEL,
  MINI_APP_METHOD_SCOPES,
  MINI_APP_METHODS,
  MINI_APP_SCOPES,
  MINI_APP_STORAGE_MAX_KEYS,
  MINI_APP_STORAGE_MAX_VALUE_BYTES,
  miniAppMethodSchemas,
  miniAppRequestSchema,
  normalizeMiniAppScopes,
  parseMiniAppRequest,
  writeMiniAppStorage,
} from "./mini-apps";

describe("mini-app scopes", () => {
  it("normalizes scope lists", () => {
    expect(normalizeMiniAppScopes(["storage", "storage", "nope", "members.read"])).toEqual([
      "storage",
      "members.read",
    ]);
  });

  it("requires every scope to be granted", () => {
    expect(hasMiniAppScopes(["storage", "members.read"], ["storage"])).toBe(true);
    expect(hasMiniAppScopes(["storage"], ["storage", "members.read"])).toBe(false);
  });

  it("maps every method to a known scope", () => {
    for (const method of MINI_APP_METHODS) {
      const scope = MINI_APP_METHOD_SCOPES[method];
      if (scope !== null) {
        expect(MINI_APP_SCOPES).toContain(scope);
      }
    }
  });

  it("ships a consistent built-in registry", () => {
    const slugs = new Set<string>();
    for (const app of BUILT_IN_MINI_APPS) {
      expect(app.slug).toMatch(/^[a-z][a-z0-9-]{1,31}$/);
      expect(slugs.has(app.slug)).toBe(false);
      slugs.add(app.slug);
      expect(app.scopes.length).toBeGreaterThan(0);
      for (const scope of app.scopes) {
        expect(MINI_APP_SCOPES).toContain(scope);
      }
    }
  });
});

describe("mini-app storage", () => {
  it("writes a value", () => {
    const result = writeMiniAppStorage({}, "notes", [{ text: "Смена" }]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.storage.notes).toEqual([{ text: "Смена" }]);
    }
  });

  it("rejects unsafe keys and unserializable values", () => {
    expect(writeMiniAppStorage({}, "../etc", 1).ok).toBe(false);
    expect(writeMiniAppStorage({}, "notes", undefined).ok).toBe(false);
    expect(writeMiniAppStorage({}, "notes", () => 1).ok).toBe(false);
    expect(jsonByteSize(undefined)).toBeNull();
    expect(jsonByteSize({ ok: true })).toBeGreaterThan(0);
  });

  it("enforces the per-value budget", () => {
    const big = "я".repeat(MINI_APP_STORAGE_MAX_VALUE_BYTES);
    expect(writeMiniAppStorage({}, "big", big).ok).toBe(false);
  });

  it("enforces the key count and total budget", () => {
    let storage: Record<string, unknown> = {};
    for (let index = 0; index < MINI_APP_STORAGE_MAX_KEYS; index += 1) {
      const result = writeMiniAppStorage(storage, `key${index}`, index);
      expect(result.ok).toBe(true);
      if (result.ok) {
        storage = result.storage;
      }
    }
    expect(writeMiniAppStorage(storage, "overflow", 1).ok).toBe(false);

    const chunk = "x".repeat(15_000);
    let total: Record<string, unknown> = {};
    for (let index = 0; index < 4; index += 1) {
      const result = writeMiniAppStorage(total, `chunk${index}`, chunk);
      expect(result.ok).toBe(true);
      if (result.ok) {
        total = result.storage;
      }
    }
    expect(writeMiniAppStorage(total, "chunk4", chunk).ok).toBe(false);
  });
});

describe("mini-app protocol", () => {
  it("parses a valid request", () => {
    const request = parseMiniAppRequest({
      channel: MINI_APP_CHANNEL,
      kind: "request",
      id: "r1",
      method: "messages.recent",
      params: { chatId: "0192f0c0-0000-7000-8000-000000000000", limit: 5 },
    });
    expect(request?.method).toBe("messages.recent");
  });

  it("rejects malformed messages", () => {
    expect(parseMiniAppRequest(null)).toBeNull();
    expect(
      parseMiniAppRequest({ channel: "other", kind: "request", id: "r1", method: "chats.list" }),
    ).toBeNull();
    expect(
      parseMiniAppRequest({
        channel: MINI_APP_CHANNEL,
        kind: "request",
        id: "",
        method: "chats.list",
      }),
    ).toBeNull();
    expect(
      parseMiniAppRequest({
        channel: MINI_APP_CHANNEL,
        kind: "request",
        id: "r1",
        method: "admin.stats",
      }),
    ).toBeNull();
  });

  it("validates method parameters", () => {
    expect(miniAppMethodSchemas["messages.recent"].safeParse({ chatId: "x" }).success).toBe(false);
    expect(
      miniAppMethodSchemas["messages.recent"].safeParse({
        chatId: "0192f0c0-0000-7000-8000-000000000000",
        limit: 51,
      }).success,
    ).toBe(false);
    expect(miniAppMethodSchemas["storage.set"].safeParse({ value: 1 }).success).toBe(false);
    expect(miniAppMethodSchemas["storage.set"].safeParse({ key: "notes", value: 1 }).success).toBe(
      true,
    );
  });

  it("accepts only request envelopes", () => {
    expect(
      miniAppRequestSchema.safeParse({
        channel: MINI_APP_CHANNEL,
        kind: "init",
        id: "r1",
        method: "chats.list",
      }).success,
    ).toBe(false);
  });
});
