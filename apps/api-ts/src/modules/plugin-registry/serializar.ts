/**
 * Output shapes of the plugin registry. The API contract is snake_case (see
 * .claude/plugins.md): returning the raw Prisma object would break the
 * frontend types, which read `entry_file`, `created_at` and so on.
 */
import type { PluginConfigField, PluginDefinedPermission } from "@utils/plugin-manifest";

const manifestOf = (p: { manifest?: unknown }): Record<string, unknown> =>
  (p.manifest && typeof p.manifest === "object" ? p.manifest : {}) as Record<string, unknown>;

/** Permissions the manifest DECLARES (the role × permission grid of the screen). */
export function readDefinedPermissions(p: { manifest?: unknown }): PluginDefinedPermission[] {
  const raw = manifestOf(p).definedPermissions;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .filter((item) => typeof item.key === "string" && item.key.length > 0)
    .map((item) => ({
      key: item.key as string,
      label: typeof item.label === "string" ? item.label : (item.key as string),
      description: typeof item.description === "string" ? item.description : undefined,
    }));
}

/** Key/value fields the manifest declares (the configuration form). */
export function readConfigSchema(p: { manifest?: unknown }): PluginConfigField[] {
  const raw = manifestOf(p).configSchema;
  return Array.isArray(raw) ? (raw as PluginConfigField[]) : [];
}

export function serializePlugin(p: any) {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    description: p.description ?? null,
    version: p.version,
    author: p.author,
    entry_file: p.entryFile,
    manifest: p.manifest,
    permissions: p.permissions,
    contributions: p.contributions ?? { sidebar: [], pages: [] },
    status: p.status,
    storage_key: p.storageKey,
    created_by: p.createdById ?? null,
    created_at: p.createdAt?.toISOString(),
    updated_at: p.updatedAt?.toISOString(),
  };
}

/**
 * What the Settings > Plugins screen draws per row. Without the raw manifest
 * or the storage key: the list does not need them, and the manifest
 * of a plugin with a backend carries the internal URL of the service.
 */
export function serializePluginDaGestao(p: any) {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    description: p.description ?? null,
    version: p.version,
    author: p.author,
    status: p.status,
    is_active: p.status === "ACTIVE",
    permissions: p.permissions ?? [],
    contributions: p.contributions ?? { sidebar: [], pages: [] },
    defined_permissions: readDefinedPermissions(p),
    has_config: readConfigSchema(p).length > 0,
    created_at: p.createdAt?.toISOString(),
    updated_at: p.updatedAt?.toISOString(),
  };
}
