import { isKnownAction } from "@utils/permissions";

export type ActionFieldError = { path: string; message: string };

/**
 * Errors of the action lists of a body (`permissions`, `granted`, `revoked`),
 * each with the field `path`.
 *
 * Whoever edits roles only grants what they themselves have: without that, whoever received
 * "Manage roles" could give themselves "Configure the workspace" and escalate alone. Denying
 * has no such lock. Fields in `grantFields` are the ones that grant.
 */
export function findActionErrors(
  body: Record<string, unknown>,
  callerActions: readonly string[],
  options: { grantFields?: string[] } = {}
): ActionFieldError[] {
  const grantFields = new Set(options.grantFields ?? ["granted", "permissions"]);
  return Object.entries(body).flatMap(([field, value]) => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) return [{ path: field, message: "Provide a list of permissions." }];
    return value.flatMap((acao, i): ActionFieldError[] => {
      if (!isKnownAction(acao)) return [{ path: `${field}[${i}]`, message: "Unknown permission." }];
      if (grantFields.has(field) && !callerActions.includes(acao)) {
        return [{ path: `${field}[${i}]`, message: "You cannot grant a permission you do not have." }];
      }
      return [];
    });
  });
}
