/**
 * Same rule as the backend (`applyMemberOverrides` in apps/api-ts/src/utils/permissions.ts):
 * role permissions, plus what was granted to the person, minus what was denied.
 * Denial wins. It is only to decide what to SHOW; the API is what blocks.
 */
export type TActionOverrides = { granted: string[]; revoked: string[] };

export const isActionAllowed = (
  action: string,
  rolePermissions: readonly string[],
  overrides: TActionOverrides | undefined
): boolean => {
  if (overrides?.revoked.includes(action)) return false;
  if (overrides?.granted.includes(action)) return true;
  return rolePermissions.includes(action);
};

/**
 * Action that a menu item or a screen requires: a catalog key, or a
 * list (any one grants it). Without a requirement, taking part in the workspace is enough.
 */
export type TRequiredAction = string | readonly string[] | undefined;

const toActionList = (required: TRequiredAction): readonly string[] =>
  typeof required === "string" ? [required] : (required ?? []);

export const isRequiredActionAllowed = (required: TRequiredAction, can: (action: string) => boolean): boolean => {
  const actions = toActionList(required);
  return actions.length === 0 || actions.some(can);
};
