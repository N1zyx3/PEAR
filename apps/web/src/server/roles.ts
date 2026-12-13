export const WORKSPACE_NAME = "Г.Р.У.Ш.А.";
export const WORKSPACE_SLUG = "pear";
export const OWNER_ROLE_NAME = "Владелец";
export const DEFAULT_ROLE_NAME = "Участник";

export function isBuiltInOwnerRole(role: { name: string; position: number }): boolean {
  return role.name === OWNER_ROLE_NAME && role.position === 100;
}

export function isDefaultRole(role: { isDefault: boolean }): boolean {
  return role.isDefault;
}
