import { z } from "zod";

import { permissionsSchema } from "./permissions";

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-f]{6}$/i, "Цвет должен быть в формате #rrggbb");

export const workspaceNameSchema = z
  .string()
  .trim()
  .min(1, "Укажите название")
  .max(64, "Максимум 64 символа");

export const roleNameSchema = z
  .string()
  .trim()
  .min(1, "Укажите название роли")
  .max(40, "Максимум 40 символов");

export const rolePositionSchema = z.number().int().min(0).max(999);

export const inviteCodeSchema = z
  .string()
  .trim()
  .min(4)
  .max(64)
  .transform((value) => value.toUpperCase());

export const inviteCreateInputSchema = z.object({
  roleId: z.uuid().optional(),
  maxUses: z.number().int().min(1).max(100).default(1),
  expiresInHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 365)
    .nullable()
    .default(null),
});

export type InviteCreateInput = z.infer<typeof inviteCreateInputSchema>;

export const inviteListInputSchema = z.object({
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export const roleCreateInputSchema = z.object({
  name: roleNameSchema,
  color: hexColorSchema.nullable().default(null),
  position: rolePositionSchema,
  permissions: permissionsSchema.default([]),
  isMentionable: z.boolean().default(true),
});

export type RoleCreateInput = z.infer<typeof roleCreateInputSchema>;

export const roleUpdateInputSchema = z.object({
  roleId: z.uuid(),
  name: roleNameSchema.optional(),
  color: hexColorSchema.nullable().optional(),
  position: rolePositionSchema.optional(),
  permissions: permissionsSchema.optional(),
  isMentionable: z.boolean().optional(),
});

export type RoleUpdateInput = z.infer<typeof roleUpdateInputSchema>;

export const memberRolesInputSchema = z.object({
  membershipId: z.uuid(),
  roleIds: z.array(z.uuid()).max(50),
});

export type MemberRolesInput = z.infer<typeof memberRolesInputSchema>;

export const workspaceUpdateInputSchema = z.object({
  name: workspaceNameSchema.optional(),
});

export type WorkspaceUpdateInput = z.infer<typeof workspaceUpdateInputSchema>;

export const auditListInputSchema = z.object({
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(50),
  action: z.string().trim().max(64).optional(),
});

export type AuditListInput = z.infer<typeof auditListInputSchema>;
