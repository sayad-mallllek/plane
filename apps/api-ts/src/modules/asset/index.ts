import Elysia from "elysia";
import { authPlugin } from "@middleware/auth";
import prisma from "@db";
import { paginate } from "@utils/pagination";
import { getWorkspaceOrFail, getProjectOrFail, requireWorkspaceMember } from "@utils/workspace";
import { saveAsset, serveAsset, copyAsset } from "@utils/storage";
import { isInicioDoArquivo } from "@utils/faixa-de-bytes";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit, type AuditActor } from "@utils/audit";

const ENTITY_TYPE_MAP: Record<string, number> = {
  COMMENT_DESCRIPTION: 4,
  ISSUE_ATTACHMENT: 2,
  ISSUE_DESCRIPTION: 2,
  DRAFT_ISSUE_DESCRIPTION: 2,
  PAGE_DESCRIPTION: 3,
  PROJECT_COVER: 1,
  USER_AVATAR: 0,
  USER_COVER: 0,
  WORKSPACE_LOGO: 0,
};

// Files are stored in the configured S3 bucket when one is set up (workspace
// settings → Storage), otherwise on local disk. See utils/storage.ts.
async function saveFile(assetId: string, file: Blob) {
  await saveAsset(assetId, file);
}

function serveFile(assetId: string, mimeType?: string | null, range?: string | null) {
  return serveAsset(assetId, mimeType, range);
}

// Entity types enum: 0=workspace, 1=project, 2=issue, 3=page, 4=comment
const ENTITY_TYPE = { WORKSPACE: 0, PROJECT: 1, ISSUE: 2, PAGE: 3, COMMENT: 4 };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Display name of the file: the upload original, with the path as fallback. */
function assetFileName(asset: { asset: string; id: string; attributes: unknown }): string {
  const original = (asset.attributes as any)?.name;
  if (typeof original === "string" && original.trim()) return original.trim();
  return asset.asset.split("/").pop() || asset.id;
}

/**
 * The ticket attachment as the product panel consumes it.
 *
 * `asset_url` is what makes the click open the file, and it depends on the convention
 * with which the attachment was stored: uploads from API v2 and the portal use the id of
 * `file_assets` as the storage key (a UUID), while records coming
 * from the service desk keep the old path. Both forms coexist, so the URL comes from
 * whichever of them is there.
 */
function serializeIssueAttachment(a: any, slug: string, projectId: string, workspaceId: string) {
  const asset: string = a.asset ?? "";
  const assetUrl = UUID_RE.test(asset)
    ? `/api/assets/v2/workspaces/${slug}/projects/${projectId}/${asset}/`
    : `/media/${asset}`;
  return {
    id: a.id,
    asset,
    asset_url: assetUrl,
    attributes: a.attributes ?? {},
    issue: a.issueId,
    issue_id: a.issueId,
    workspace: workspaceId,
    project: projectId,
    created_by: a.createdById ?? null,
    updated_by: a.updatedById ?? null,
    created_at: a.createdAt?.toISOString(),
    updated_at: a.updatedAt?.toISOString(),
  };
}

/**
 * Converts the storage response into a download ("save as") instead of
 * inline viewing. Reuses the body and headers that `serveAsset` already
 * built (Content-Type and cache) and only adds the Content-Disposition.
 * The `filename*` in RFC 5987 preserves accents; the plain `filename` is the
 * fallback for old clients, which is why it goes without non-ASCII characters.
 */
function asAttachment(response: Response, fileName: string): Response {
  const headers = new Headers(response.headers);
  const asciiName = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");
  headers.set(
    "Content-Disposition",
    `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
  );
  return new Response(response.body, { status: response.status, headers });
}

/**
 * Common flow of the two download routes (workspace and project): checks the
 * record, audits the access and returns the binary as an attachment.
 * `null` means "not found" — the caller responds 404.
 */
async function downloadWorkspaceAsset(opts: {
  workspaceId: string;
  assetId: string;
  actor: AuditActor;
  headers: Record<string, string | undefined>;
  metadata?: Record<string, unknown>;
}): Promise<Response | null> {
  const asset = await prisma.fileAsset.findFirst({
    where: { id: opts.assetId, workspaceId: opts.workspaceId, isDeleted: false },
  });
  if (!asset) return null;
  // LGPD: downloading an attachment is data access — records who, what and from where.
  recordAudit({
    workspaceId: opts.workspaceId,
    entity: AUDIT_ENTITIES.ATTACHMENT,
    entityId: asset.id,
    action: AUDIT_ACTIONS.DOWNLOAD,
    actor: opts.actor,
    headers: opts.headers,
    metadata: { nome: assetFileName(asset), tipo: asset.mimeType, ...opts.metadata },
  });
  // The storage key is the asset id (see saveFile/serveFile above).
  const fileResponse = await serveFile(asset.id, asset.mimeType);
  if (!fileResponse) return null;
  return asAttachment(fileResponse, assetFileName(asset));
}

/**
 * The legacy routes identify the file by the last segment of the old URL
 * (e.g. "<uuid>-foto.png"), which matches the end of the `asset` field. Some
 * newer records carry the id itself in that position, so we accept both
 * forms — the id only enters the filter when it is a valid UUID, because the
 * column is of type uuid and Prisma would reject any other text.
 */
function legacyAssetMatch(assetKey: string) {
  const alternativas: any[] = [{ asset: { endsWith: assetKey } }];
  if (UUID_RE.test(assetKey)) alternativas.push({ id: assetKey });
  return alternativas;
}

// Workspace-scoped asset routes, resolved by the slug.
const workspaceAssetRoutes = new Elysia({ prefix: "/workspaces/:slug" })
  .use(authPlugin)

  // ── Workspace-level file assets ───────────────────────────────────────────

  .post("/assets/", async ({ params: { slug }, body, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const b = body as any;
    if (!b.asset) {
      set.status = 400;
      return { detail: "asset (file path/key) is required." };
    }

    const asset = await prisma.fileAsset.create({
      data: {
        workspaceId: ws.id,
        entityType: b.entity_type ?? ENTITY_TYPE.WORKSPACE,
        entityId: b.entity_id || null,
        asset: b.asset,
        size: b.size ?? 0,
        mimeType: b.mime_type ?? null,
        attributes: b.attributes ?? {},
        isUploaded: b.is_uploaded ?? false,
      },
    });
    set.status = 201;
    return asset;
  })

  .get("/assets/", async ({ params: { slug }, user, query }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const where: any = { workspaceId: ws.id, isDeleted: false };
    if (query.entity_type !== undefined) where.entityType = Number(query.entity_type);
    if (query.entity_id) where.entityId = query.entity_id;
    return paginate({
      query: (skip, take) => prisma.fileAsset.findMany({ where, skip, take, orderBy: { createdAt: "desc" } }),
      count: () => prisma.fileAsset.count({ where }),
      cursor: query.cursor as string | undefined,
    });
  })

  .get("/assets/:asset_id/", async ({ params: { slug, asset_id }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    return prisma.fileAsset.findFirstOrThrow({ where: { id: asset_id, workspaceId: ws.id, isDeleted: false } });
  })

  .patch("/assets/:asset_id/", async ({ params: { slug, asset_id }, body, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const b = body as any;
    const data: any = {};
    if (b.is_uploaded !== undefined) data.isUploaded = b.is_uploaded;
    if (b.attributes !== undefined) data.attributes = b.attributes;
    await prisma.fileAsset.findFirstOrThrow({ where: { id: asset_id, workspaceId: ws.id } });
    return prisma.fileAsset.update({ where: { id: asset_id }, data });
  })

  .delete("/assets/:asset_id/", async ({ params: { slug, asset_id }, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    await prisma.fileAsset.findFirstOrThrow({ where: { id: asset_id, workspaceId: ws.id } });
    await prisma.fileAsset.update({ where: { id: asset_id }, data: { isDeleted: true, deletedAt: new Date() } });
    set.status = 204;
    return null;
  })

  // ── Issue attachments (IssueAttachment model) ────────────────────────────

  .get(
    "/projects/:project_id/issues/:issue_id/attachments/",
    async ({ params: { slug, project_id, issue_id }, user, query }) => {
      const ws = await getWorkspaceOrFail(slug);
      await getProjectOrFail(ws.id, project_id, user.id);
      const where = { issueId: issue_id, deletedAt: null };
      return paginate({
        query: (skip, take) => prisma.issueAttachment.findMany({ where, skip, take, orderBy: { createdAt: "desc" } }),
        count: () => prisma.issueAttachment.count({ where }),
        cursor: query.cursor as string | undefined,
      });
    }
  )

  .post(
    "/projects/:project_id/issues/:issue_id/attachments/",
    async ({ params: { slug, project_id, issue_id }, body, user, set }) => {
      const ws = await getWorkspaceOrFail(slug);
      await getProjectOrFail(ws.id, project_id, user.id);
      const b = body as any;
      if (!b.asset) {
        set.status = 400;
        return { detail: "asset is required." };
      }

      const attachment = await prisma.issueAttachment.create({
        data: {
          issueId: issue_id,
          workspaceId: ws.id,
          projectId: project_id,
          asset: b.asset,
          attributes: b.attributes ?? {},
          externalSource: b.external_source ?? null,
          externalId: b.external_id ?? null,
        },
      });
      set.status = 201;
      return attachment;
    }
  )

  .delete(
    "/projects/:project_id/issues/:issue_id/attachments/:attachment_id/",
    async ({ params: { slug, project_id, issue_id, attachment_id }, user, set }) => {
      const ws = await getWorkspaceOrFail(slug);
      await getProjectOrFail(ws.id, project_id, user.id);
      await prisma.issueAttachment.update({ where: { id: attachment_id }, data: { deletedAt: new Date() } });
      set.status = 204;
      return null;
    }
  );

// ── Legacy file-assets routes ─────────────────────────────────────────────────
// They live outside the "/workspaces/:slug" prefix because in the old paths the
// word "file-assets" takes the slug position:
//   /workspaces/file-assets/:workspace_id/:asset_key/
// The editor still uses these paths for images uploaded before API v2
// (the ones that show up in the document as an absolute URL).
const legacyFileAssetRoutes = new Elysia()
  .use(authPlugin)

  .delete(
    "/workspaces/file-assets/:workspace_id/:asset_key/",
    async ({ params: { workspace_id, asset_key }, user, set }) => {
      if (!UUID_RE.test(workspace_id)) {
        set.status = 400;
        return { detail: "Invalid workspace." };
      }
      await requireWorkspaceMember(workspace_id, user.id);
      // Soft delete, like the other asset routes: the editor allows undo.
      await prisma.fileAsset.updateMany({
        where: { workspaceId: workspace_id, OR: legacyAssetMatch(asset_key) },
        data: { isDeleted: true, deletedAt: new Date() },
      });
      set.status = 204;
      return null;
    }
  )

  .post(
    "/workspaces/file-assets/:workspace_id/:asset_key/restore/",
    async ({ params: { workspace_id, asset_key }, user, set }) => {
      if (!UUID_RE.test(workspace_id)) {
        set.status = 400;
        return { detail: "Invalid workspace." };
      }
      await requireWorkspaceMember(workspace_id, user.id);
      await prisma.fileAsset.updateMany({
        where: { workspaceId: workspace_id, OR: legacyAssetMatch(asset_key) },
        data: { isDeleted: false, deletedAt: null },
      });
      return { status: "restored" };
    }
  )

  // User's own avatar/cover: no workspace in the path, the owner is the
  // link in entityId — that is why it enters the filter (nobody deletes someone else's).
  .delete("/users/file-assets/:asset_key/", async ({ params: { asset_key }, user, set }) => {
    await prisma.fileAsset.updateMany({
      where: { entityId: user.id, OR: legacyAssetMatch(asset_key) },
      data: { isDeleted: true, deletedAt: new Date() },
    });
    set.status = 204;
    return null;
  });

// Gathers the two sets under the same export already registered in src/index.ts.
export const assetModule = new Elysia().use(workspaceAssetRoutes).use(legacyFileAssetRoutes);

// ── assets/v2 — new attachment API (frontend calls /api/assets/v2/workspaces/...) ──────
export const assetV2Module = new Elysia({ prefix: "/assets/v2/workspaces/:slug" })
  .use(authPlugin)

  // ── Workspace-level asset upload ─────────────────────────────────────────────
  .post("/", async ({ params: { slug }, body, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    const b = body as any;
    const entityTypeStr = b.entity_type ?? "WORKSPACE_LOGO";
    const ext = (b.name ?? "file").split(".").pop() ?? "bin";
    const asset = await prisma.fileAsset.create({
      data: {
        workspaceId: ws.id,
        entityType: ENTITY_TYPE_MAP[entityTypeStr] ?? 0,
        entityId: b.entity_identifier || null,
        asset: `ws/${ws.id}/${Date.now()}.${ext}`,
        size: b.size ?? 0,
        mimeType: b.type ?? null,
        attributes: { name: b.name, type: b.type, size: b.size, entity_type: entityTypeStr },
        isUploaded: false,
      },
    });
    set.status = 200;
    return {
      asset_id: asset.id,
      asset_url: `/api/assets/v2/workspaces/${slug}/${asset.id}/`,
      upload_data: { url: `/api/assets/v2/workspaces/${slug}/${asset.id}/upload/`, fields: {} },
    };
  })

  .patch("/:asset_id/", async ({ params: { slug, asset_id } }) => {
    const ws = await getWorkspaceOrFail(slug);
    await prisma.fileAsset
      .updateMany({ where: { id: asset_id, workspaceId: ws.id }, data: { isUploaded: true } })
      .catch(() => {});
    return { status: "uploaded" };
  })

  .post("/:asset_id/upload/", async ({ params: { slug, asset_id }, body }) => {
    const ws = await getWorkspaceOrFail(slug);
    const file: Blob | null = (body as any).file ?? null;
    if (file) await saveFile(asset_id, file).catch(() => {});
    await prisma.fileAsset
      .updateMany({ where: { id: asset_id, workspaceId: ws.id }, data: { isUploaded: true } })
      .catch(() => {});
    return { status: "uploaded", asset_id };
  })

  .get("/:asset_id/", async ({ params: { slug, asset_id }, set, user, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    const asset = await prisma.fileAsset.findFirst({ where: { id: asset_id, workspaceId: ws.id, isDeleted: false } });
    if (!asset) {
      set.status = 404;
      return { detail: "File not found." };
    }
    // LGPD: downloading an attachment is data access — records who, what and from where.
    // Once per access: the following chunks of the video do not count again.
    if (isInicioDoArquivo(headers.range))
      recordAudit({
        workspaceId: ws.id,
        entity: AUDIT_ENTITIES.ATTACHMENT,
        entityId: asset.id,
        action: AUDIT_ACTIONS.DOWNLOAD,
        actor: user,
        headers,
        metadata: { nome: (asset.attributes as any)?.name ?? null, tipo: asset.mimeType },
      });
    const fileResponse = await serveFile(asset_id, asset.mimeType, headers.range);
    if (fileResponse) return fileResponse;
    return { id: asset.id, asset_url: `/media/${asset.asset}`, asset: asset.asset };
  })

  // Download of the workspace attachment ("download" button of the editor).
  .get("/download/:asset_id/", async ({ params: { slug, asset_id }, set, user, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    const response = await downloadWorkspaceAsset({ workspaceId: ws.id, assetId: asset_id, actor: user, headers });
    if (!response) {
      set.status = 404;
      return { detail: "File not found." };
    }
    return response;
  })

  .delete("/:asset_id/", async ({ params: { slug, asset_id }, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await prisma.fileAsset
      .updateMany({ where: { id: asset_id, workspaceId: ws.id }, data: { isDeleted: true, deletedAt: new Date() } })
      .catch(() => {});
    set.status = 204;
    return null;
  })

  .post("/:asset_id/bulk/", async ({ params: { slug }, body }) => {
    const ws = await getWorkspaceOrFail(slug);
    const ids: string[] = (body as any).asset_ids ?? [];
    if (ids.length)
      await prisma.fileAsset
        .updateMany({ where: { id: { in: ids }, workspaceId: ws.id }, data: { isUploaded: true } })
        .catch(() => {});
    return { updated: ids.length };
  })

  .get("/check/:asset_id/", async ({ params: { slug, asset_id }, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    const asset = await prisma.fileAsset.findFirst({ where: { id: asset_id, workspaceId: ws.id } });
    return { exists: !!asset, is_uploaded: asset?.isUploaded ?? false };
  })

  .post("/restore/:asset_id/", async ({ params: { slug, asset_id } }) => {
    const ws = await getWorkspaceOrFail(slug);
    await prisma.fileAsset
      .updateMany({ where: { id: asset_id, workspaceId: ws.id }, data: { isDeleted: false, deletedAt: null } })
      .catch(() => {});
    return { status: "restored" };
  })

  .post("/duplicate-assets/:asset_id/", async ({ params: { slug, asset_id }, body, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    const b = body as any;
    const original = await prisma.fileAsset.findFirst({ where: { id: asset_id, workspaceId: ws.id } });
    if (!original) {
      set.status = 404;
      return { detail: "File not found." };
    }
    const dup = await prisma.fileAsset.create({
      data: {
        workspaceId: ws.id,
        projectId: b.project_id || original.projectId,
        entityType: original.entityType,
        entityId: b.entity_id || original.entityId,
        asset: original.asset,
        size: original.size,
        mimeType: original.mimeType,
        attributes: original.attributes as any,
        isUploaded: original.isUploaded,
      },
    });
    // Copy the underlying file (S3 or local) to the new asset id.
    await copyAsset(asset_id, dup.id).catch(() => {});
    return { [asset_id]: dup.id };
  })

  // ── User assets ──────────────────────────────────────────────────────────────
  .post("/user-assets/", async ({ body, user, set }) => {
    const b = body as any;
    const entityTypeStr = b.entity_type ?? "USER_AVATAR";
    const ext = (b.name ?? "file").split(".").pop() ?? "bin";
    const asset = await prisma.fileAsset.create({
      data: {
        entityType: ENTITY_TYPE_MAP[entityTypeStr] ?? 0,
        entityId: user.id,
        asset: `user/${user.id}/${Date.now()}.${ext}`,
        size: b.size ?? 0,
        mimeType: b.type ?? null,
        attributes: { name: b.name, type: b.type, size: b.size, entity_type: entityTypeStr },
        isUploaded: false,
      },
    });
    set.status = 200;
    return {
      asset_id: asset.id,
      asset_url: `/api/assets/v2/user-assets/${asset.id}/`,
      upload_data: { url: `/api/assets/v2/user-assets/${asset.id}/upload/`, fields: {} },
    };
  })

  // ── Project-level assets ─────────────────────────────────────────────────────
  .post("/projects/:project_id/", async ({ params: { slug, project_id }, body, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    const b = body as any;
    const entityTypeStr = b.entity_type ?? "PROJECT_COVER";
    const ext = (b.name ?? "file").split(".").pop() ?? "bin";
    const asset = await prisma.fileAsset.create({
      data: {
        workspaceId: ws.id,
        projectId: project_id,
        entityType: ENTITY_TYPE_MAP[entityTypeStr] ?? 1,
        entityId: b.entity_identifier || null,
        asset: `proj/${project_id}/${Date.now()}.${ext}`,
        size: b.size ?? 0,
        mimeType: b.type ?? null,
        attributes: { name: b.name, type: b.type, size: b.size, entity_type: entityTypeStr },
        isUploaded: false,
      },
    });
    set.status = 200;
    return {
      asset_id: asset.id,
      asset_url: `/api/assets/v2/workspaces/${slug}/projects/${project_id}/${asset.id}/`,
      upload_data: { url: `/api/assets/v2/workspaces/${slug}/projects/${project_id}/${asset.id}/upload/`, fields: {} },
    };
  })

  .patch("/projects/:project_id/:asset_id/", async ({ params: { slug, project_id, asset_id } }) => {
    const ws = await getWorkspaceOrFail(slug);
    await prisma.fileAsset
      .updateMany({ where: { id: asset_id, workspaceId: ws.id }, data: { isUploaded: true } })
      .catch(() => {});
    return { status: "uploaded" };
  })

  .post("/projects/:project_id/:asset_id/upload/", async ({ params: { slug, project_id, asset_id }, body }) => {
    const ws = await getWorkspaceOrFail(slug);
    const file: Blob | null = (body as any).file ?? null;
    if (file) await saveFile(asset_id, file).catch(() => {});
    await prisma.fileAsset
      .updateMany({ where: { id: asset_id, workspaceId: ws.id }, data: { isUploaded: true } })
      .catch(() => {});
    return { status: "uploaded", asset_id };
  })

  .get("/projects/:project_id/:asset_id/", async ({ params: { slug, project_id, asset_id }, set, user, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    const asset = await prisma.fileAsset.findFirst({ where: { id: asset_id, workspaceId: ws.id, isDeleted: false } });
    if (!asset) {
      set.status = 404;
      return { detail: "File not found." };
    }
    // LGPD: downloading an attachment is data access — records who, what and from where.
    // Once per access: the following chunks of the video do not count again.
    if (isInicioDoArquivo(headers.range))
      recordAudit({
        workspaceId: ws.id,
        entity: AUDIT_ENTITIES.ATTACHMENT,
        entityId: asset.id,
        action: AUDIT_ACTIONS.DOWNLOAD,
        actor: user,
        headers,
        metadata: { nome: (asset.attributes as any)?.name ?? null, tipo: asset.mimeType },
      });
    const fileResponse = await serveFile(asset_id, asset.mimeType, headers.range);
    if (fileResponse) return fileResponse;
    return { id: asset.id, asset_url: `/media/${asset.asset}`, asset: asset.asset };
  })

  // Download of the project attachment ("download" button of the editor).
  .get(
    "/projects/:project_id/download/:asset_id/",
    async ({ params: { slug, project_id, asset_id }, set, user, headers }) => {
      const ws = await getWorkspaceOrFail(slug);
      const response = await downloadWorkspaceAsset({
        workspaceId: ws.id,
        assetId: asset_id,
        actor: user,
        headers,
        metadata: { projeto: project_id },
      });
      if (!response) {
        set.status = 404;
        return { detail: "File not found." };
      }
      return response;
    }
  )

  // Soft delete of the project attachment (the editor deletes the image removed from the text).
  .delete("/projects/:project_id/:asset_id/", async ({ params: { slug, asset_id }, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await prisma.fileAsset
      .updateMany({ where: { id: asset_id, workspaceId: ws.id }, data: { isDeleted: true, deletedAt: new Date() } })
      .catch(() => {});
    set.status = 204;
    return null;
  })

  .post("/projects/:project_id/:asset_id/bulk/", async ({ params: { slug }, body }) => {
    const ws = await getWorkspaceOrFail(slug);
    const ids: string[] = (body as any).asset_ids ?? [];
    if (ids.length)
      await prisma.fileAsset
        .updateMany({ where: { id: { in: ids }, workspaceId: ws.id }, data: { isUploaded: true } })
        .catch(() => {});
    return { updated: ids.length };
  })

  // RAW list, without a pagination envelope: it is the contract the ticket panel
  // consumes (`TIssueAttachment[]` in issue_attachment.service.ts). Enveloped, the
  // list arrived as an object in the store's `addAttachments` and the panel stayed
  // empty even with an attachment in the database. The equivalent /api/v1 route is still paginated —
  // it is the one the mobile app uses.
  .get(
    "/projects/:project_id/issues/:issue_id/attachments/",
    async ({ params: { slug, project_id, issue_id }, user }) => {
      const ws = await getWorkspaceOrFail(slug);
      await getProjectOrFail(ws.id, project_id, user.id);
      const anexos = await prisma.issueAttachment.findMany({
        where: { issueId: issue_id, deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
      return anexos.map((a) => serializeIssueAttachment(a, slug, project_id, ws.id));
    }
  )

  .post(
    "/projects/:project_id/issues/:issue_id/attachments/",
    async ({ params: { slug, project_id, issue_id }, body, user, set }) => {
      const ws = await getWorkspaceOrFail(slug);
      await getProjectOrFail(ws.id, project_id, user.id);
      const b = body as any;
      const attachment = await prisma.issueAttachment.create({
        data: {
          issueId: issue_id,
          workspaceId: ws.id,
          projectId: project_id,
          asset: b.asset ?? "",
          attributes: b.attributes ?? {},
        },
      });
      set.status = 201;
      return {
        id: attachment.id,
        issue: issue_id,
        workspace: ws.id,
        project: project_id,
        asset: attachment.asset,
        attributes: attachment.attributes ?? {},
        created_at: attachment.createdAt?.toISOString(),
      };
    }
  )

  .delete(
    "/projects/:project_id/issues/:issue_id/attachments/:attachment_id/",
    async ({ params: { slug, project_id, issue_id, attachment_id }, user, set }) => {
      const ws = await getWorkspaceOrFail(slug);
      await getProjectOrFail(ws.id, project_id, user.id);
      await prisma.issueAttachment.update({ where: { id: attachment_id }, data: { deletedAt: new Date() } });
      set.status = 204;
      return null;
    }
  )

  .post(
    "/projects/:project_id/issues/:issue_id/attachments/generate-upload-url/",
    async ({ params: { slug, project_id, issue_id }, body, user, set }) => {
      const ws = await getWorkspaceOrFail(slug);
      await getProjectOrFail(ws.id, project_id, user.id);
      const b = body as any;
      const asset = await prisma.fileAsset.create({
        data: {
          workspaceId: ws.id,
          projectId: project_id,
          entityType: ENTITY_TYPE_MAP["ISSUE_ATTACHMENT"] ?? 2,
          entityId: issue_id,
          asset: `issues/${issue_id}/${Date.now()}-${b.name ?? "file"}`,
          size: b.size ?? 0,
          mimeType: b.type ?? null,
          attributes: { name: b.name },
          isUploaded: false,
        },
      });
      set.status = 200;
      return {
        asset_id: asset.id,
        asset_url: `/api/assets/v2/workspaces/${slug}/projects/${project_id}/${asset.id}/`,
        upload_data: {
          url: `/api/assets/v2/workspaces/${slug}/projects/${project_id}/${asset.id}/upload/`,
          fields: {},
        },
      };
    }
  );

// ── User assets module (separate prefix) ─────────────────────────────────────
export const userAssetV2Module = new Elysia({ prefix: "/assets/v2/user-assets" })
  .use(authPlugin)

  .post("/", async ({ body, user, set }) => {
    const b = body as any;
    const entityTypeStr = b.entity_type ?? "USER_AVATAR";
    const ext = (b.name ?? "file").split(".").pop() ?? "bin";
    const asset = await prisma.fileAsset.create({
      data: {
        entityType: ENTITY_TYPE_MAP[entityTypeStr] ?? 0,
        entityId: user.id,
        asset: `user/${user.id}/${Date.now()}.${ext}`,
        size: b.size ?? 0,
        mimeType: b.type ?? null,
        attributes: { name: b.name, type: b.type, size: b.size, entity_type: entityTypeStr },
        isUploaded: false,
      },
    });
    set.status = 200;
    return {
      asset_id: asset.id,
      asset_url: `/api/assets/v2/user-assets/${asset.id}/`,
      upload_data: { url: `/api/assets/v2/user-assets/${asset.id}/upload/`, fields: {} },
    };
  })

  .patch("/:asset_id/", async ({ params: { asset_id }, user }) => {
    await prisma.fileAsset
      .updateMany({ where: { id: asset_id, entityId: user.id }, data: { isUploaded: true } })
      .catch(() => {});
    return { status: "uploaded" };
  })

  .post("/:asset_id/upload/", async ({ params: { asset_id }, body, user }) => {
    const file: Blob | null = (body as any).file ?? null;
    if (file) await saveFile(asset_id, file).catch(() => {});
    await prisma.fileAsset.updateMany({ where: { id: asset_id }, data: { isUploaded: true } }).catch(() => {});
    return { status: "uploaded", asset_id };
  })

  .get("/:asset_id/", async ({ params: { asset_id }, set, user, headers }) => {
    const asset = await prisma.fileAsset.findFirst({ where: { id: asset_id, isDeleted: false } });
    if (!asset) {
      set.status = 404;
      return { detail: "File not found." };
    }
    // LGPD: downloading an attachment is data access — records who, what and from where.
    // This route has no workspace in the path; it uses the file's own.
    if (asset.workspaceId && isInicioDoArquivo(headers.range))
      recordAudit({
        workspaceId: asset.workspaceId,
        entity: AUDIT_ENTITIES.ATTACHMENT,
        entityId: asset.id,
        action: AUDIT_ACTIONS.DOWNLOAD,
        actor: user,
        headers,
        metadata: { nome: (asset.attributes as any)?.name ?? null, tipo: asset.mimeType },
      });
    const fileResponse = await serveFile(asset_id, asset.mimeType, headers.range);
    if (fileResponse) return fileResponse;
    return { id: asset.id, asset_url: `/media/${asset.asset}` };
  })

  .delete("/:asset_id/", async ({ params: { asset_id }, user, set }) => {
    await prisma.fileAsset
      .updateMany({ where: { id: asset_id, entityId: user.id }, data: { isDeleted: true, deletedAt: new Date() } })
      .catch(() => {});
    set.status = 204;
    return null;
  });
