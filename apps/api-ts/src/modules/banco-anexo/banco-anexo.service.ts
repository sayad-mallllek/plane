/**
 * Attached database: the backup server link expires every hour, so the
 * block stores only the backup number and the link is generated on each click. Whoever sees the
 * ticket downloads; Plane only asks the plugin for the backup that is attached in a system
 * text (description or comment). Rules in `banco-anexo.rules.ts`.
 */
import prisma from "@db";
import {
  PERMISSOES_DO_DOWNLOAD,
  SLUG_DO_PLUGIN_DE_BACKUPS,
  buildMarcaDoEnvio,
} from "@modules/banco-anexo/banco-anexo.rules";
import { sendAoBackendDoPlugin, type RespostaDoPlugin } from "@modules/plugin-sdk-gateway/backend-do-plugin";

export async function isEnvioAnexadoNoSistema(projectId: string, envio: string): Promise<boolean> {
  const marca = buildMarcaDoEnvio(envio);
  const [chamados, comentarios] = await Promise.all([
    prisma.issue.count({ where: { projectId, deletedAt: null, descriptionHtml: { contains: marca } } }),
    prisma.issueComment.count({ where: { projectId, deletedAt: null, commentHtml: { contains: marca } } }),
  ]);
  return chamados + comentarios > 0;
}

/** Name of the workspace entities by service desk code (the code the plugin knows). */
export async function findNomesPorCodigoDoSac(workspaceId: string): Promise<Map<string, string>> {
  const entidades = await prisma.entity.findMany({
    where: { workspaceId, deletedAt: null, sacCode: { not: null } },
    select: { sacCode: true, name: true },
  });
  return new Map(entidades.map((e) => [String(e.sacCode), e.name]));
}

export const findPluginDeBackups = () =>
  prisma.plugin.findFirst({
    where: { slug: SLUG_DO_PLUGIN_DE_BACKUPS, status: "ACTIVE", deletedAt: null },
    select: { id: true, manifest: true },
  });

type Pedido = {
  plugin: { id: string; manifest: unknown };
  user: { id: string; displayName?: string | null; email?: string | null };
  workspaceId: string;
};

/** Asks the plugin to prepare the file (202, with the preparation id to track). */
export const sendPreparacao = (pedido: Pedido, envio: string): Promise<RespostaDoPlugin> =>
  sendAoBackendDoPlugin({
    ...pedido,
    method: "POST",
    subPath: "/v1/bancos/preparar",
    body: Buffer.from(JSON.stringify({ envio: Number(envio) })),
    contentType: "application/json",
    perms: PERMISSOES_DO_DOWNLOAD,
  });

/** One level of the picker search (month, system, entity, files). */
export const readBusca = (pedido: Pedido, caminho: string, query: Record<string, unknown>): Promise<RespostaDoPlugin> =>
  sendAoBackendDoPlugin({ ...pedido, method: "GET", subPath: caminho, query, perms: PERMISSOES_DO_DOWNLOAD });

/** Preparation status: `pronto` carries the file URL. */
export const readPreparacao = (pedido: Pedido, preparacaoId: string): Promise<RespostaDoPlugin> =>
  sendAoBackendDoPlugin({
    ...pedido,
    method: "GET",
    subPath: `/v1/bancos/preparar/${encodeURIComponent(preparacaoId)}`,
    perms: PERMISSOES_DO_DOWNLOAD,
  });
