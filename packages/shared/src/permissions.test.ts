import { describe, expect, it } from "vitest";

import {
  canGrantRoles,
  canManageRole,
  collectPermissions,
  hasPermission,
  highestPosition,
  manageableRoles,
  normalizePermissions,
  type ActorLike,
} from "./permissions";

const member = {
  permissions: ["send_messages", "attach_files"],
  position: 0,
};

const moderator = {
  permissions: ["send_messages", "manage_messages", "kick_members"],
  position: 10,
};

const admin = {
  permissions: ["manage_roles", "create_invites"],
  position: 50,
};

const ownerRole = {
  permissions: ["manage_roles"],
  position: 100,
};

function actor(roles: (typeof member)[], isOwner = false): ActorLike {
  return { isOwner, roles };
}

describe("permission engine", () => {
  it("unions permissions across roles", () => {
    const granted = collectPermissions([member, admin]);
    expect([...granted].sort()).toEqual([
      "attach_files",
      "create_invites",
      "manage_roles",
      "send_messages",
    ]);
  });

  it("gives the owner every permission", () => {
    expect(hasPermission(actor([], true), "ban_members")).toBe(true);
    expect(hasPermission(actor([]), "ban_members")).toBe(false);
  });

  it("checks a single permission", () => {
    expect(hasPermission(actor([member]), "send_messages")).toBe(true);
    expect(hasPermission(actor([member]), "manage_roles")).toBe(false);
  });

  it("computes the highest position", () => {
    expect(highestPosition([member, admin])).toBe(50);
    expect(highestPosition([])).toBe(-1);
  });

  it("forbids managing roles at or above your position", () => {
    const moderatorActor = actor([moderator]);
    expect(canManageRole(moderatorActor, member)).toBe(true);
    expect(canManageRole(moderatorActor, moderator)).toBe(false);
    expect(canManageRole(moderatorActor, admin)).toBe(false);
    expect(canManageRole(actor([ownerRole], true), admin)).toBe(true);
  });

  it("only grants roles strictly below the actor", () => {
    const moderatorActor = actor([moderator]);
    expect(canGrantRoles(moderatorActor, [member])).toBe(true);
    expect(canGrantRoles(moderatorActor, [moderator])).toBe(false);
    expect(canGrantRoles(moderatorActor, [member, admin])).toBe(false);
  });

  it("filters manageable roles for pickers", () => {
    const options = manageableRoles(actor([moderator]), [member, moderator, admin]);
    expect(options).toEqual([member]);
    expect(manageableRoles(actor([], true), [member, admin])).toEqual([member, admin]);
  });

  it("drops unknown permission strings", () => {
    expect(normalizePermissions(["send_messages", "drop_tables", "send_messages"])).toEqual([
      "send_messages",
    ]);
  });
});
