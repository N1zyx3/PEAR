import { z } from "zod";

/**
 * Workspace permissions. The server is the source of truth: every tRPC
 * procedure that mutates workspace state checks these values, the UI only
 * uses them as hints.
 */
export const PERMISSIONS = [
  "manage_workspace",
  "manage_roles",
  "manage_channels",
  "manage_apps",
  "manage_messages",
  "send_messages",
  "attach_files",
  "mention_everyone",
  "mention_roles",
  "pin_messages",
  "create_invites",
  "kick_members",
  "ban_members",
  "view_audit_log",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const permissionSchema = z.enum(PERMISSIONS);

export const permissionsSchema = z.array(permissionSchema).max(PERMISSIONS.length);

export const OWNER_PERMISSIONS: readonly Permission[] = PERMISSIONS;

/** Conservative defaults for a freshly invited member. */
export const DEFAULT_MEMBER_PERMISSIONS: readonly Permission[] = [
  "send_messages",
  "attach_files",
  "mention_roles",
];

/** Role shape needed by the permission engine. */
export interface RoleLike {
  permissions: readonly string[];
  position: number;
  isDefault?: boolean;
}

export interface ActorLike {
  isOwner: boolean;
  roles: readonly RoleLike[];
}

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

/** Drops unknown permission strings that might come from an old client or DB row. */
export function normalizePermissions(values: readonly string[]): Permission[] {
  return [...new Set(values.filter(isPermission))];
}

/** Union of all permissions granted by the actor's roles. */
export function collectPermissions(roles: readonly RoleLike[]): Set<Permission> {
  const granted = new Set<Permission>();

  for (const role of roles) {
    for (const permission of normalizePermissions(role.permissions)) {
      granted.add(permission);
    }
  }

  return granted;
}

export function hasPermission(actor: ActorLike, permission: Permission): boolean {
  if (actor.isOwner) {
    return true;
  }

  return collectPermissions(actor.roles).has(permission);
}

export function hasAnyPermission(actor: ActorLike, permissions: readonly Permission[]): boolean {
  if (actor.isOwner) {
    return true;
  }

  const granted = collectPermissions(actor.roles);
  return permissions.some((permission) => granted.has(permission));
}

/** Highest role position held by the actor, or -1 when they have no roles. */
export function highestPosition(roles: readonly RoleLike[]): number {
  return roles.reduce((highest, role) => Math.max(highest, role.position), -1);
}

/**
 * Role hierarchy rule: the workspace owner can manage every role; everyone
 * else may only manage roles strictly below their highest role. Editing or
 * deleting a role at or above your own position is forbidden.
 */
export function canManageRole(actor: ActorLike, target: RoleLike): boolean {
  if (actor.isOwner) {
    return true;
  }

  return highestPosition(actor.roles) > target.position;
}

/**
 * Inviting or promoting somebody is allowed only with roles strictly below
 * the actor's highest role. The owner may grant any role.
 */
export function canGrantRoles(actor: ActorLike, roles: readonly RoleLike[]): boolean {
  if (actor.isOwner) {
    return true;
  }

  const actorPosition = highestPosition(actor.roles);
  return roles.every((role) => role.position < actorPosition);
}

/** Roles the actor may put in the invite autocomplete. */
export function manageableRoles<T extends RoleLike>(actor: ActorLike, roles: readonly T[]): T[] {
  if (actor.isOwner) {
    return [...roles];
  }

  const actorPosition = highestPosition(actor.roles);
  return roles.filter((role) => role.position < actorPosition);
}
