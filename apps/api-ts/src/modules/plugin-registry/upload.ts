/**
 * Upload pipeline for a plugin bundle (.zip), shared by BOTH entry
 * points: the global route `POST /plugins/` (IT API key) and the
 * Settings > Plugins screen (`POST /workspaces/:slug/plugins/`).
 *
 * One place only because both need the same care: resolve the action BEFORE
 * writing the package (otherwise a refused version would overwrite the bundle in use)
 * and record one row per version in the history.
 */
import prisma from "@db";
import { pluginStorage } from "@utils/plugin-storage";
import { extractPluginZip } from "@utils/plugin-zip";
import { validatePluginManifest } from "@utils/plugin-manifest";
import { PLUGIN_UPLOAD_ACAO, resolvePluginUploadAcao, type PluginUploadAcao } from "@utils/plugin-upload";
import type { ValidatedPluginManifest } from "@utils/plugin-manifest";
import type { Plugin, Prisma } from "@prisma/client";

interface IPluginUpload {
  manifest: ValidatedPluginManifest;
  rawManifest: unknown;
  entryFilename: string;
  storageKey: string;
  userId: string;
  cadastrado: Plugin | null;
}

const buildPluginData = ({ manifest, rawManifest, entryFilename, storageKey }: IPluginUpload) => ({
  name: manifest.name,
  description: manifest.description || null,
  version: manifest.version,
  author: manifest.author,
  entryFile: entryFilename,
  manifest: rawManifest as any,
  permissions: manifest.permissions,
  contributions: manifest.contributions as any,
  storageKey,
});

// A new registration and a re-upload after deletion come in active (an upload by admin/IT does not
// go through approval). A version update keeps the current status: a plugin
// disabled by the instance admin does not come back on its own with the IT upload.
const SAVE_PLUGIN_POR_ACAO: Record<
  PluginUploadAcao,
  (tx: Prisma.TransactionClient, upload: IPluginUpload) => Promise<Plugin>
> = {
  [PLUGIN_UPLOAD_ACAO.CREATE]: (tx, upload) =>
    tx.plugin.create({
      data: { ...buildPluginData(upload), slug: upload.manifest.slug, status: "ACTIVE", createdById: upload.userId },
    }),
  [PLUGIN_UPLOAD_ACAO.UPGRADE]: (tx, upload) =>
    tx.plugin.update({ where: { id: upload.cadastrado!.id }, data: buildPluginData(upload) }),
  [PLUGIN_UPLOAD_ACAO.REINSTALL]: (tx, upload) =>
    tx.plugin.update({
      where: { id: upload.cadastrado!.id },
      data: { ...buildPluginData(upload), status: "ACTIVE", deletedAt: null },
    }),
};

// `plugin.upload` remains the name of a new registration in the existing logs.
const AUDIT_ACTION_POR_ACAO: Record<PluginUploadAcao, string> = {
  [PLUGIN_UPLOAD_ACAO.CREATE]: "plugin.upload",
  [PLUGIN_UPLOAD_ACAO.UPGRADE]: "plugin.upgrade",
  [PLUGIN_UPLOAD_ACAO.REINSTALL]: "plugin.reinstall",
};

const STATUS_HTTP_POR_ACAO: Record<PluginUploadAcao, number> = {
  [PLUGIN_UPLOAD_ACAO.CREATE]: 201,
  [PLUGIN_UPLOAD_ACAO.UPGRADE]: 200,
  [PLUGIN_UPLOAD_ACAO.REINSTALL]: 200,
};

export function auditLog(action: string, userId: string, pluginId?: string, meta?: Record<string, unknown>) {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      source: "plugin-module",
      action,
      user_id: userId,
      plugin_id: pluginId ?? null,
      ...meta,
    })
  );
}

/** One row per version: re-uploading a version that was already here updates its row. */
async function savePluginVersion(tx: Prisma.TransactionClient, pluginId: string, upload: IPluginUpload) {
  const data = {
    storageKey: upload.storageKey,
    manifest: upload.rawManifest as any,
    contributions: upload.manifest.contributions as any,
  };
  const existente = await tx.pluginVersion.findFirst({ where: { pluginId, version: upload.manifest.version } });
  if (existente) return tx.pluginVersion.update({ where: { id: existente.id }, data });
  return tx.pluginVersion.create({ data: { ...data, pluginId, version: upload.manifest.version } });
}

export interface IPluginBundleSalvo {
  plugin: Plugin;
  /** 201 on a new registration, 200 on update and re-upload. */
  status: number;
}

/** Reads the .zip, validates the manifest, writes the files and registers (or updates) the plugin. */
export async function savePluginBundle(zipBuffer: Buffer, userId: string): Promise<IPluginBundleSalvo> {
  const { manifest: rawManifest, entryBuffer, entryFilename, files } = extractPluginZip(zipBuffer);
  const manifest = validatePluginManifest(rawManifest);

  // Slug already registered (even deleted): update or reactivate instead of creating.
  const cadastrado = await prisma.plugin.findUnique({ where: { slug: manifest.slug } });
  const acao = resolvePluginUploadAcao(cadastrado, manifest.version, manifest.slug);

  const baseDir = `${manifest.slug}/${manifest.version}`;
  const storageKey = `${baseDir}/${entryFilename}`;
  await pluginStorage.put(storageKey, entryBuffer);
  for (const [name, buf] of Object.entries(files)) {
    if (name === entryFilename) continue;
    await pluginStorage.put(`${baseDir}/${name}`, buf);
  }

  const upload: IPluginUpload = { manifest, rawManifest, entryFilename, storageKey, userId, cadastrado };
  const plugin = await prisma.$transaction(async (tx) => {
    const p = await SAVE_PLUGIN_POR_ACAO[acao](tx, upload);
    await savePluginVersion(tx, p.id, upload);
    return p;
  });

  auditLog(AUDIT_ACTION_POR_ACAO[acao], userId, plugin.id, { slug: plugin.slug, version: plugin.version });
  return { plugin, status: STATUS_HTTP_POR_ACAO[acao] };
}
