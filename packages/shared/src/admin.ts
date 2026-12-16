import { z } from "zod";

import {
  highestPosition,
  normalizePermissions,
  permissionsSchema,
  type ActorLike,
  type Permission,
} from "./permissions";

export const banReasonSchema = z
  .string()
  .trim()
  .max(200, "Причина бана: максимум 200 символов")
  .nullable()
  .optional();

export const banMemberInputSchema = z.object({
  membershipId: z.uuid(),
  reason: banReasonSchema,
});

export type BanMemberInput = z.infer<typeof banMemberInputSchema>;

export const unbanMemberInputSchema = z.object({
  membershipId: z.uuid(),
});

export type UnbanMemberInput = z.infer<typeof unbanMemberInputSchema>;

export const channelOverrideInputSchema = z
  .object({
    chatId: z.uuid(),
    roleId: z.uuid(),
    allow: permissionsSchema.default([]),
    deny: permissionsSchema.default([]),
  })
  .superRefine((input, ctx) => {
    const allowed = new Set(input.allow);
    const overlap = input.deny.find((permission) => allowed.has(permission));

    if (overlap) {
      ctx.addIssue({
        code: "custom",
        path: ["deny"],
        message: `Право ${overlap} не может быть одновременно разрешено и запрещено`,
      });
    }
  });

export type ChannelOverrideInput = z.infer<typeof channelOverrideInputSchema>;

export const channelOverrideDeleteInputSchema = z.object({
  chatId: z.uuid(),
  roleId: z.uuid(),
});

export type ChannelOverrideDeleteInput = z.infer<typeof channelOverrideDeleteInputSchema>;

export const channelArchiveInputSchema = z.object({
  chatId: z.uuid(),
  archived: z.boolean(),
});

export type ChannelArchiveInput = z.infer<typeof channelArchiveInputSchema>;

/** Role hierarchy rule shared by kick, ban and role assignment. */
export function canModerateMember(
  actor: ActorLike & { isOwner: boolean },
  target: ActorLike & { isOwner: boolean },
): boolean {
  if (target.isOwner) {
    return false;
  }

  if (actor.isOwner) {
    return true;
  }

  return highestPosition(actor.roles) > highestPosition(target.roles);
}

export interface ChannelOverrideLike {
  roleId: string;
  allow: readonly string[];
  deny: readonly string[];
}

/**
 * Applies role-channel overrides on top of the workspace permission set.
 * Every matching role contributes; deny always wins over allow, even when two
 * roles of the same actor disagree.
 */
export function resolveChannelPermissions(
  base: readonly Permission[],
  roleIds: Iterable<string>,
  overrides: readonly ChannelOverrideLike[],
): Set<Permission> {
  const roles = new Set(roleIds);
  const denied = new Set<Permission>();
  const allowed = new Set<Permission>();

  for (const override of overrides) {
    if (!roles.has(override.roleId)) {
      continue;
    }

    for (const permission of normalizePermissions(override.deny)) {
      denied.add(permission);
    }
    for (const permission of normalizePermissions(override.allow)) {
      allowed.add(permission);
    }
  }

  const effective = new Set<Permission>();

  for (const permission of normalizePermissions(base)) {
    if (!denied.has(permission)) {
      effective.add(permission);
    }
  }
  for (const permission of allowed) {
    if (!denied.has(permission)) {
      effective.add(permission);
    }
  }

  return effective;
}
