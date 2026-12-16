import { describe, expect, it } from "vitest";

import { canModerateMember, channelOverrideInputSchema, resolveChannelPermissions } from "./admin";

const owner = { isOwner: true, roles: [] };
const admin = { isOwner: false, roles: [{ permissions: ["manage_roles"], position: 50 }] };
const moderator = { isOwner: false, roles: [{ permissions: ["kick_members"], position: 10 }] };
const member = { isOwner: false, roles: [{ permissions: ["send_messages"], position: 0 }] };

describe("admin rules", () => {
  it("protects the owner and requires strictly higher position", () => {
    expect(canModerateMember(admin, owner)).toBe(false);
    expect(canModerateMember(owner, admin)).toBe(true);
    expect(canModerateMember(moderator, member)).toBe(true);
    expect(canModerateMember(moderator, moderator)).toBe(false);
    expect(canModerateMember(admin, moderator)).toBe(true);
  });

  it("lets deny win over allow from another role", () => {
    const effective = resolveChannelPermissions(
      ["send_messages", "attach_files", "mention_roles"],
      ["role-a", "role-b", "role-c"],
      [
        { roleId: "role-a", allow: ["send_messages", "pin_messages"], deny: [] },
        { roleId: "role-b", allow: [], deny: ["send_messages", "attach_files"] },
        { roleId: "role-c", allow: ["manage_messages"], deny: [] },
      ],
    );

    expect([...effective].sort()).toEqual(["manage_messages", "mention_roles", "pin_messages"]);
  });

  it("ignores overrides for roles the actor does not hold and unknown permissions", () => {
    const effective = resolveChannelPermissions(
      ["send_messages"],
      ["role-a"],
      [{ roleId: "role-b", allow: ["manage_channels", "drop_tables"], deny: ["send_messages"] }],
    );

    expect([...effective]).toEqual(["send_messages"]);
  });

  it("rejects contradictory override input", () => {
    const result = channelOverrideInputSchema.safeParse({
      chatId: "0190a5e2-7e8c-7d61-8b5f-4b9f9f7e0001",
      roleId: "0190a5e2-7e8c-7d61-8b5f-4b9f9f7e0002",
      allow: ["send_messages"],
      deny: ["send_messages"],
    });

    expect(result.success).toBe(false);
  });
});
