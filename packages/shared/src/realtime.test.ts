import { describe, expect, it } from "vitest";

import { directMessageKey } from "./chats";
import { signSocketToken, verifySocketToken } from "./socket-token";

describe("direct message key", () => {
  it("does not depend on who opens the chat", () => {
    expect(directMessageKey("a", "b")).toBe(directMessageKey("b", "a"));
  });

  it("is stable for the same pair", () => {
    expect(directMessageKey("user-1", "user-2")).toBe("user-1:user-2");
  });
});

describe("socket token", () => {
  const secret = "test-secret-with-enough-entropy-000000";
  const payload = {
    userId: "user-1",
    membershipId: "membership-1",
    workspaceId: "workspace-1",
  };

  it("round-trips a valid token", () => {
    const token = signSocketToken(payload, secret, 60, 1_000_000);
    const verified = verifySocketToken(token, secret, 1_000_000);

    expect(verified).toMatchObject(payload);
  });

  it("rejects a tampered signature", () => {
    const token = signSocketToken(payload, secret, 60, 1_000_000);
    const [body] = token.split(".");

    expect(verifySocketToken(`${body}.deadbeef`, secret, 1_000_000)).toBeNull();
  });

  it("rejects an expired token", () => {
    const token = signSocketToken(payload, secret, 60, 1_000_000);

    expect(verifySocketToken(token, secret, 1_000_000 + 61_000)).toBeNull();
  });

  it("rejects a foreign secret", () => {
    const token = signSocketToken(payload, secret, 60, 1_000_000);

    expect(verifySocketToken(token, "another-secret-000000000000000000", 1_000_000)).toBeNull();
  });
});
