import Elysia from "elysia";
import { swagger } from "@elysiajs/swagger";
import { createHmac, createHash, randomUUID } from "crypto";
import { authPlugin } from "@middleware/auth";
import prisma from "@db";
import { sendAoBackendDoPlugin } from "@modules/plugin-sdk-gateway/backend-do-plugin";
import { buildProxyResponseHeaders, isRespostaEmFluxo } from "@utils/proxy-response";
import { EProjectAction, hasWorkspaceAction } from "@utils/permission-checks";
import {
  findAction,
  findActions,
  findCurrentUser,
  findEntities,
  findEntity,
  findIntake,
  findIntakes,
  findUser,
  findUsers,
  findWorkerItem,
  findWorkerItems,
  getActionStats,
  getEntityStats,
  getIntakeStats,
  getPeriodStats,
  getStatsOverview,
  getWorkerItemStats,
} from "@utils/sdk-gateway-data";
import {
  readWorkspaceSlug,
  requireMemberWorkspaceId,
  requireSdkGatewayScope,
  resolveOptionalWorkspaceId,
} from "@utils/sdk-gateway-scope";

// ── Generic helpers for the SDK evolution (config / permissions / backend) ──────
function manifestOf(plugin: any): any {
  return (plugin?.manifest ?? {}) as any;
}
function configSchemaOf(plugin: any): any[] {
  const m = manifestOf(plugin);
  return Array.isArray(m.configSchema) ? m.configSchema : [];
}
function secretKeysOf(plugin: any): Set<string> {
  return new Set(
    configSchemaOf(plugin)
      .filter((f: any) => f?.secret || f?.type === "secret")
      .map((f: any) => f.key)
  );
}
function redactSecrets(values: Record<string, unknown>, plugin: any): Record<string, unknown> {
  const secrets = secretKeysOf(plugin);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values ?? {})) out[k] = secrets.has(k) ? (v ? "***" : "") : v;
  return out;
}

/** Effective plugin permissions for a user in a workspace (instance admin ⇒ all). */
async function resolvePluginPermissions(plugin: any, user: any, workspaceId: string | null): Promise<string[]> {
  const defined: string[] = (manifestOf(plugin).definedPermissions ?? []).map((p: any) => p.key).filter(Boolean);
  if (user?.isInstanceAdmin || user?.isSuperuser) return defined;
  if (!workspaceId) return [];
  const member = await prisma.workspaceMember.findFirst({
    where: { workspaceId, memberId: user.id, isActive: true, deletedAt: null },
    select: { role: true },
  });
  const subjects: Array<{ subjectType: string; subjectId: string }> = [{ subjectType: "user", subjectId: user.id }];
  if (member) subjects.push({ subjectType: "role", subjectId: String(member.role) });
  const grants = await prisma.pluginPermissionGrant.findMany({
    where: { pluginId: plugin.id, workspaceId, OR: subjects },
    select: { permission: true },
  });
  const granted = new Set(grants.map((g) => g.permission));
  return defined.filter((p) => granted.has(p));
}

async function canAdminPlugin(plugin: any, user: any, workspaceId: string | null): Promise<boolean> {
  if (user?.isInstanceAdmin || user?.isSuperuser) return true;
  // Whoever manages plugins in the Settings screen also configures the plugin:
  // without this the workspace admin would open the form and get a 403 on save.
  if (workspaceId && (await hasWorkspaceAction(workspaceId, user.id, EProjectAction.PLUGIN_MANAGE))) return true;
  const perms = await resolvePluginPermissions(plugin, user, workspaceId);
  return perms.some((p) => p.endsWith(".admin"));
}

// G4 — entity external identifiers. Expose every identifier-ish field plus an
// `external_refs` map so a plugin can resolve the entity by an admin-configured
// key (e.g. external_id / legacy_id / cnpj) without anything hardcoded.
const ENTITY_SELECT = {
  id: true,
  name: true,
  workspaceId: true,
  createdAt: true,
  entityType: true,
  city: true,
  state: true,
  cnpj: true,
  email: true,
  phone: true,
  isActive: true,
  legacyId: true,
  sacCode: true,
  externalSource: true,
  externalId: true,
} as const;

function serializeEntity(e: any) {
  const externalRefs: Record<string, string> = {};
  const put = (k: string, v: unknown) => {
    if (v !== null && v !== undefined && String(v).length > 0) externalRefs[k] = String(v);
  };
  put("id", e.id);
  put("external_id", e.externalId);
  put("legacy_id", e.legacyId);
  put("sac_code", e.sacCode);
  put("cnpj", e.cnpj);
  put("external_source", e.externalSource);
  return {
    id: e.id,
    name: e.name,
    entity_type: e.entityType ?? null,
    city: e.city ?? null,
    state: e.state ?? null,
    cnpj: e.cnpj ?? null,
    email: e.email ?? null,
    phone: e.phone ?? null,
    is_active: e.isActive ?? null,
    legacy_id: e.legacyId ?? null,
    sac_code: e.sacCode ?? null,
    external_source: e.externalSource ?? null,
    external_id: e.externalId ?? null,
    external_refs: externalRefs,
    workspace_id: e.workspaceId,
    created_at: isoDate(e.createdAt),
  };
}

// ── Plugin auth middleware ──────────────────────────────────────────────────────
// Validates that the request comes from an active plugin with the required permission.

// `scoped`, not `global`: the global derive leaked into every module mounted afterwards
// in src/index.ts. The widget's (mounted earlier) required X-Widget-Id even on the routes
// of this gateway, which answered 400 "X-Widget-Id header missing." for a plugin.
const pluginAuthPlugin = new Elysia({ name: "plugin-auth" }).use(authPlugin).derive({ as: "scoped" }, async (ctx) => {
  const pluginId = ctx.headers["x-plugin-id"];
  if (!pluginId) {
    ctx.set.status = 400;
    throw Object.assign(new Error("X-Plugin-Id header missing."), { status: 400 });
  }
  const plugin = await prisma.plugin.findFirst({
    where: { id: pluginId, status: "ACTIVE", deletedAt: null },
  });
  if (!plugin) {
    ctx.set.status = 403;
    throw Object.assign(new Error("Plugin not found or inactive."), { status: 403 });
  }
  return { plugin };
});

function requirePermission(plugin: { permissions: string[] }, permission: string, set: any) {
  if (!plugin.permissions.includes(permission)) {
    set.status = 403;
    throw Object.assign(new Error(`The plugin does not have the permission "${permission}".`), { status: 403 });
  }
}

function isoDate(d: any) {
  if (!d) return null;
  return d instanceof Date ? d.toISOString() : String(d);
}

function respondNotFound(set: any, detail: string) {
  set.status = 404;
  return { detail };
}

const ENTITY_CONTRACT = { select: ENTITY_SELECT, serialize: serializeEntity };

// ── Gateway module ────────────────────────────────────────────────────────────

export const pluginSdkGatewayModule = new Elysia({ prefix: "/plugin-sdk" })
  .use(
    swagger({
      path: "/plugin-docs",
      documentation: {
        info: {
          title: "Plugin SDK Gateway",
          version: "1.0.0",
          description:
            "Public gateway for plugins. All requests require X-Plugin-Id header and valid user authentication. Mirrors the Widget SDK data APIs and adds UI-surface contributions (sidebar / pages).",
        },
        tags: [
          { name: "worker-items", description: "Worker Items (Issues)" },
          { name: "intakes", description: "Intake items" },
          { name: "actions", description: "Actions" },
          { name: "stats", description: "Statistics" },
          { name: "users", description: "Users" },
          { name: "entities", description: "Entities" },
        ],
        components: {
          securitySchemes: {
            ApiKeyAuth: { type: "apiKey", in: "header", name: "X-Api-Key" },
            PluginId: { type: "apiKey", in: "header", name: "X-Plugin-Id" },
          },
        },
        security: [{ ApiKeyAuth: [], PluginId: [] }],
      },
    })
  )
  .use(pluginAuthPlugin)

  // ═══════════════════════════════════════════════════════════════════════════
  //  DATA APIs — todas exigem workspace_slug + membro (@utils/sdk-gateway-scope)
  // ═══════════════════════════════════════════════════════════════════════════

  .get("/worker-items", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "worker-items.read", set);
    return findWorkerItems(await requireSdkGatewayScope(query, user.id), query as any);
  })

  .get("/worker-items/stats", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "worker-items.read", set);
    return getWorkerItemStats(await requireSdkGatewayScope(query, user.id), query as any);
  })

  .get("/worker-items/:id", async ({ params: { id }, query, user, plugin, set }) => {
    requirePermission(plugin, "worker-items.read", set);
    const item = await findWorkerItem(await requireSdkGatewayScope(query, user.id), id);
    return item ?? respondNotFound(set, "Ticket not found.");
  })

  .get("/intakes", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "intakes.read", set);
    return findIntakes(await requireSdkGatewayScope(query, user.id), query as any);
  })

  .get("/intakes/stats", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "intakes.read", set);
    return getIntakeStats(await requireSdkGatewayScope(query, user.id));
  })

  .get("/intakes/:id", async ({ params: { id }, query, user, plugin, set }) => {
    requirePermission(plugin, "intakes.read", set);
    const intake = await findIntake(await requireSdkGatewayScope(query, user.id), id);
    return intake ?? respondNotFound(set, "Request not found.");
  })

  .get("/actions", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "actions.read", set);
    return findActions(await requireSdkGatewayScope(query, user.id), query as any);
  })

  .get("/actions/stats", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "actions.read", set);
    return getActionStats(await requireSdkGatewayScope(query, user.id));
  })

  .get("/actions/:id", async ({ params: { id }, query, user, plugin, set }) => {
    requirePermission(plugin, "actions.read", set);
    const action = await findAction(await requireSdkGatewayScope(query, user.id), id);
    return action ?? respondNotFound(set, "Action not found.");
  })

  .get("/stats/overview", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "stats.read", set);
    return getStatsOverview(await requireSdkGatewayScope(query, user.id));
  })

  .get("/stats/period", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "stats.read", set);
    const q = query as any;
    const scope = await requireSdkGatewayScope(q, user.id);
    if (!q.start_date || !q.end_date) {
      set.status = 400;
      return { detail: "start_date and end_date are required." };
    }
    return getPeriodStats(scope, q.start_date, q.end_date);
  })

  .get("/stats/entity/:entity_id", async ({ params: { entity_id }, query, user, plugin, set }) => {
    requirePermission(plugin, "stats.read", set);
    return getEntityStats(await requireSdkGatewayScope(query, user.id), entity_id);
  })

  // The user themselves does not depend on a workspace.
  .get("/users/me", async ({ user, plugin, set }) => {
    requirePermission(plugin, "users.read", set);
    return (await findCurrentUser(user.id)) ?? respondNotFound(set, "User not found.");
  })

  .get("/users", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "users.read", set);
    return findUsers(await requireSdkGatewayScope(query, user.id), query as any);
  })

  .get("/users/:id", async ({ params: { id }, query, user, plugin, set }) => {
    requirePermission(plugin, "users.read", set);
    const found = await findUser(await requireSdkGatewayScope(query, user.id), id);
    return found ?? respondNotFound(set, "User not found.");
  })

  .get("/entities", async ({ query, user, plugin, set }) => {
    requirePermission(plugin, "entities.read", set);
    return findEntities(await requireSdkGatewayScope(query, user.id), query as any, ENTITY_CONTRACT);
  })

  .get("/entities/:id", async ({ params: { id }, query, user, plugin, set }) => {
    requirePermission(plugin, "entities.read", set);
    const entity = await findEntity(await requireSdkGatewayScope(query, user.id), id, ENTITY_CONTRACT);
    return entity ?? respondNotFound(set, "Entity not found.");
  })

  // ═══════════════════════════════════════════════════════════════════════════
  //  G1 — INSTANCE CONFIGURATION
  // ═══════════════════════════════════════════════════════════════════════════

  .get("/config/schema", async ({ plugin }) => configSchemaOf(plugin))

  .get("/config", async ({ query, plugin, user }) => {
    const q = query as any;
    const scope = q.scope === "instance" ? "instance" : "workspace";
    let scopeId: string | null = null;
    if (scope === "workspace") {
      scopeId = await requireMemberWorkspaceId(readWorkspaceSlug(q), user.id);
    }
    const row = await prisma.pluginConfig.findFirst({ where: { pluginId: plugin.id, scope, scopeId } });
    const defaults: Record<string, unknown> = {};
    for (const f of configSchemaOf(plugin)) if (f?.default !== undefined) defaults[f.key] = f.default;
    const values = { ...defaults, ...(((row?.value as any) ?? {}) as Record<string, unknown>) };
    return redactSecrets(values, plugin);
  })

  .put("/config", async ({ query, body, plugin, user, set }) => {
    const b = (body as any) ?? {};
    const scope = b.scope === "instance" ? "instance" : "workspace";
    let scopeId: string | null = null;
    if (scope === "workspace") {
      const slug = readWorkspaceSlug({ workspace_slug: b.workspace_slug ?? (query as any).workspace_slug });
      scopeId = await requireMemberWorkspaceId(slug, user.id);
    }
    if (!(await canAdminPlugin(plugin, user, scopeId))) {
      set.status = 403;
      return { detail: "Only administrators can change the plugin configuration." };
    }
    const incoming = (b.values ?? {}) as Record<string, unknown>;
    const existing = await prisma.pluginConfig.findFirst({ where: { pluginId: plugin.id, scope, scopeId } });
    const merged: Record<string, unknown> = { ...(((existing?.value as any) ?? {}) as Record<string, unknown>) };
    const secrets = secretKeysOf(plugin);
    for (const [k, v] of Object.entries(incoming)) {
      // Keep the stored secret when the client sends the redaction placeholder / empty.
      if (secrets.has(k) && (v === "***" || v === "" || v == null)) continue;
      merged[k] = v;
    }
    if (existing) {
      await prisma.pluginConfig.update({
        where: { id: existing.id },
        data: { value: merged as any, updatedById: user.id },
      });
    } else {
      await prisma.pluginConfig.create({
        data: { pluginId: plugin.id, scope, scopeId, value: merged as any, updatedById: user.id },
      });
    }
    return { ok: true };
  })

  // ═══════════════════════════════════════════════════════════════════════════
  //  G2 — CUSTOM PERMISSIONS
  // ═══════════════════════════════════════════════════════════════════════════

  .get("/me/permissions", async ({ query, plugin, user }) => {
    const workspaceId = await resolveOptionalWorkspaceId(query, user.id);
    return resolvePluginPermissions(plugin, user, workspaceId);
  })

  // ═══════════════════════════════════════════════════════════════════════════
  //  G3 — AUTHENTICATED PROXY TO THE PLUGIN'S OWN BACKEND
  // ═══════════════════════════════════════════════════════════════════════════
  //  ALL /backend/* → forwards to manifest.backend.baseUrl with signed identity
  //  headers. The browser never learns the backend URL/secrets. JSON & empty
  //  bodies are fully supported; large multipart streaming is refined in a later
  //  phase (or via the verifiable-token path).
  .all("/backend/*", async ({ plugin, user, params, query, body, request, set }) => {
    // Another user's workspace is 403: without this the proxy would sign X-Plugin-Workspace for
    // a workspace the user does not belong to, and the backend would trust it.
    const workspaceId = await resolveOptionalWorkspaceId(query, user.id);
    const subPath = "/" + String((params as any)["*"] ?? "").replace(/^\/+/, "");
    const perms = await resolvePluginPermissions(plugin, user, workspaceId);

    const method = request.method.toUpperCase();
    let bodyBuf: Buffer | undefined;
    if (method !== "GET" && method !== "HEAD") {
      if (typeof body === "string") bodyBuf = Buffer.from(body);
      else if (body && typeof body === "object") bodyBuf = Buffer.from(JSON.stringify(body));
      else {
        try {
          bodyBuf = Buffer.from(await request.arrayBuffer());
        } catch {
          bodyBuf = undefined;
        }
      }
    }

    const envio = await sendAoBackendDoPlugin({
      plugin,
      user,
      workspaceId,
      method,
      subPath,
      query: (query as Record<string, unknown>) ?? {},
      body: bodyBuf,
      contentType: request.headers.get("content-type"),
      perms,
      correlationId: request.headers.get("x-correlation-id"),
    });
    if (!envio.ok) {
      set.status = envio.status;
      return { detail: envio.detail };
    }
    const { resposta: resp, correlationId } = envio;

    const outHeaders = buildProxyResponseHeaders(resp.headers, correlationId);
    // SSE streams through; everything else goes with a known size (ver utils/proxy-response).
    if (isRespostaEmFluxo(resp.headers.get("content-type")))
      return new Response(resp.body, { status: resp.status, headers: outHeaders });
    return new Response(await resp.arrayBuffer(), { status: resp.status, headers: outHeaders });
  });
