/**
 * Imports into the workspace WIKI what the legacy intranet kept outside tickets:
 *
 *   1. Virtual disk: the files in DISCO_DIR become the "Processes" page, with
 *      one attachment block per file. The title of each attachment comes from the
 *      MySQL `arquivos` registry (when the name matches); without MySQL, from the file name.
 *   2. Service desk FAQ (`faq_categorias` > `faq_subcategorias` > `faq_questoes`):
 *      one page per category, child of the "FAQ" page. A category with no question
 *      does not become a page.
 *
 * Idempotent: pages are found by (external_source, external_id) and
 * rewritten; attachments, by `attributes.legacy_path` inside the page. Running
 * again updates the content without duplicating anything.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... WORKSPACE_SLUG=quality \
 *   bun run scripts/import-wiki-legado.ts
 *
 * Options (env):
 *   DISCO_DIR=/path/arquivos_disco      folder with the virtual disk files
 *   IMPORT_OWNER_EMAIL=...              owner of the pages (default: the oldest admin of the workspace)
 *   MYSQL_HOST / MYSQL_PORT / MYSQL_USER / MYSQL_PASS / MYSQL_DB (like the other service desk scripts)
 *   DRY_RUN=true        only reports
 *   SKIP_DISCO=true / SKIP_FAQ=true
 */
import { readdir, stat } from "fs/promises";
import path from "path";
import prisma from "@db";
import { saveAsset } from "@utils/storage";
import {
  buildFaqCategoriaHtml,
  buildProcessosHtml,
  findTituloDoArquivo,
  normalizeNomeDeArquivo,
  stripHtml,
} from "@utils/wiki-legado";
import type { ArquivoDoDisco, SubcategoriaDoFaq } from "@utils/wiki-legado";

const MYSQL_CONFIG = {
  host: process.env.MYSQL_HOST ?? "10.1.2.32",
  port: Number(process.env.MYSQL_PORT ?? 3306),
  user: process.env.MYSQL_USER ?? "developer",
  password: process.env.MYSQL_PASS ?? "qualitydev",
  database: process.env.MYSQL_DB ?? "quality_site_dev",
  ssl: false as const,
};

const WORKSPACE_SLUG = process.env.WORKSPACE_SLUG ?? "quality";
const DISCO_DIR = process.env.DISCO_DIR ?? "/home/mateusseiboth/dev/php/siteintranet/intranet/arquivos_disco";
const DRY_RUN = process.env.DRY_RUN === "true";
const SKIP_DISCO = process.env.SKIP_DISCO === "true";
const SKIP_FAQ = process.env.SKIP_FAQ === "true";

/** Mark of the pages created by this script (dedupe on a new run). */
const EXTERNAL_SOURCE = "intranet_legado";
/** `file_assets.entity_type` of page content (the same as the editor upload). */
const ENTITY_TYPE_PAGE = 3;

type MySqlConn = { query: (sql: string) => Promise<[unknown, unknown]>; end: () => Promise<void> };
type Contexto = { workspaceId: string; ownerId: string; mysql: MySqlConn | null };

const log = (mensagem: string) => console.log(`[wiki-legado] ${mensagem}`);

async function connectMysql(): Promise<MySqlConn | null> {
  try {
    const mysql2 = await import("mysql2/promise");
    // `as any`: the mysql2 ConnectionOptions overloads do not accept `ssl: false`.
    return (await mysql2.createConnection({ ...MYSQL_CONFIG } as any)) as unknown as MySqlConn;
  } catch (erro) {
    log(`MySQL unavailable (${(erro as Error).message}); the FAQ is left out and the titles come from the file name.`);
    return null;
  }
}

async function queryRows<T>(mysql: MySqlConn, sql: string): Promise<T[]> {
  const [rows] = await mysql.query(sql);
  return rows as T[];
}

/**
 * Creates or rewrites the page. The Yjs binary is zeroed on purpose: `live`
 * rebuilds the document from the HTML on the next open.
 */
async function upsertPagina(
  ctx: Contexto,
  dados: { externalId: string; name: string; html: string; parentId: string | null; sortOrder: number }
): Promise<string> {
  const existente = await prisma.page.findFirst({
    where: {
      workspaceId: ctx.workspaceId,
      externalSource: EXTERNAL_SOURCE,
      externalId: dados.externalId,
      deletedAt: null,
    },
    select: { id: true },
  });
  const conteudo = {
    name: dados.name,
    descriptionHtml: dados.html,
    descriptionStripped: stripHtml(dados.html),
    descriptionBinary: null,
    parentId: dados.parentId,
    sortOrder: dados.sortOrder,
    updatedById: ctx.ownerId,
  };
  if (DRY_RUN) return existente?.id ?? `dry-${dados.externalId}`;
  if (existente) {
    await prisma.page.update({ where: { id: existente.id }, data: conteudo });
    return existente.id;
  }
  const criada = await prisma.page.create({
    data: {
      ...conteudo,
      workspaceId: ctx.workspaceId,
      ownedById: ctx.ownerId,
      createdById: ctx.ownerId,
      externalSource: EXTERNAL_SOURCE,
      externalId: dados.externalId,
    },
    select: { id: true },
  });
  return criada.id;
}

/** Registered name of each virtual disk file, by the normalized path key. */
async function readCatalogoDoDisco(mysql: MySqlConn | null): Promise<Map<string, string>> {
  if (!mysql) return new Map();
  const linhas = await queryRows<{ arquivo_nome: string; caminho: string }>(
    mysql,
    "SELECT arquivo_nome, caminho FROM arquivos WHERE caminho IS NOT NULL"
  );
  return new Map(linhas.map((l) => [normalizeNomeDeArquivo(l.caminho), l.arquivo_nome.trim()]));
}

/** Attachment of the file in the page: reuses what was already imported, else saves. */
async function saveAnexo(
  ctx: Contexto,
  pageId: string,
  arquivo: string
): Promise<{ assetId: string; tamanho: number; mimeType: string }> {
  const caminho = path.join(DISCO_DIR, arquivo);
  const blob = Bun.file(caminho);
  const mimeType = blob.type.split(";")[0] || "application/octet-stream";
  const tamanho = (await stat(caminho)).size;
  const legacyPath = `arquivos_disco/${arquivo}`;
  if (DRY_RUN) return { assetId: `dry-${arquivo}`, tamanho, mimeType };

  const existente = await prisma.fileAsset.findFirst({
    where: {
      workspaceId: ctx.workspaceId,
      entityId: pageId,
      isDeleted: false,
      attributes: { path: ["legacy_path"], equals: legacyPath },
    },
    select: { id: true },
  });
  if (existente) return { assetId: existente.id, tamanho, mimeType };

  const asset = await prisma.fileAsset.create({
    data: {
      workspaceId: ctx.workspaceId,
      entityType: ENTITY_TYPE_PAGE,
      entityId: pageId,
      asset: `ws/${ctx.workspaceId}/wiki/${arquivo}`,
      size: tamanho,
      mimeType,
      isUploaded: true,
      attributes: {
        name: arquivo,
        type: mimeType,
        size: tamanho,
        entity_type: "PAGE_DESCRIPTION",
        legacy_path: legacyPath,
      },
    },
  });
  // The key in storage is the asset id (see `serveAsset`).
  await saveAsset(asset.id, blob);
  return { assetId: asset.id, tamanho, mimeType };
}

async function importDisco(ctx: Contexto): Promise<void> {
  const entradas = await readdir(DISCO_DIR, { withFileTypes: true });
  const arquivos = entradas.filter((e) => e.isFile()).map((e) => e.name);
  log(`Virtual disk: ${arquivos.length} file(s) in ${DISCO_DIR}`);
  const catalogo = await readCatalogoDoDisco(ctx.mysql);

  const pageId = await upsertPagina(ctx, {
    externalId: "processos",
    name: "Processes",
    html: "<p></p>",
    parentId: null,
    sortOrder: 10_000,
  });
  const anexos: ArquivoDoDisco[] = [];
  for (const arquivo of arquivos) {
    const salvo = await saveAnexo(ctx, pageId, arquivo);
    anexos.push({ titulo: findTituloDoArquivo(catalogo, arquivo), nome: arquivo, ...salvo });
    log(`  attachment: ${arquivo}`);
  }
  await upsertPagina(ctx, {
    externalId: "processos",
    name: "Processes",
    html: buildProcessosHtml(anexos),
    parentId: null,
    sortOrder: 10_000,
  });
  log(`  page "Processes" with ${anexos.length} attachment(s)`);
}

type LinhaDoFaq = {
  categoria_id: number;
  categoria: string;
  subcategoria_id: number;
  subcategoria: string;
  pergunta: string | null;
  resposta: string | null;
  tags: string | null;
  sistema: string | null;
};

/** Groups the FAQ rows into category > subcategory > questions. */
function groupFaq(linhas: LinhaDoFaq[]) {
  const categorias = new Map<number, { nome: string; subcategorias: Map<number, SubcategoriaDoFaq> }>();
  for (const l of linhas) {
    const categoria = categorias.get(l.categoria_id) ?? { nome: l.categoria.trim(), subcategorias: new Map() };
    categorias.set(l.categoria_id, categoria);
    const sub = categoria.subcategorias.get(l.subcategoria_id) ?? { nome: l.subcategoria.trim(), perguntas: [] };
    categoria.subcategorias.set(l.subcategoria_id, sub);
    if (l.pergunta?.trim()) {
      sub.perguntas.push({ pergunta: l.pergunta.trim(), resposta: l.resposta ?? "", sistema: l.sistema, tags: l.tags });
    }
  }
  return categorias;
}

async function importFaq(ctx: Contexto): Promise<void> {
  if (!ctx.mysql) return;
  const linhas = await queryRows<LinhaDoFaq>(
    ctx.mysql,
    `SELECT c.faq_categorias_id AS categoria_id, c.faq_categorias_nome AS categoria,
            s.faq_subcategorias_id AS subcategoria_id, s.faq_subcategorias_nome AS subcategoria,
            q.faq_questoes_perguntas AS pergunta, q.faq_questoes_respostas AS resposta,
            q.faq_questoes_tags AS tags, si.sistemas_nome AS sistema
       FROM faq_categorias c
       JOIN faq_subcategorias s ON s.faq_subcategorias_categorias_id = c.faq_categorias_id
       LEFT JOIN faq_questoes q ON q.faq_questoes_subcategorias_id = s.faq_subcategorias_id
       LEFT JOIN sistemas si ON si.sistemas_id = q.faq_questoes_sistemas_id
      ORDER BY c.faq_categorias_nome, s.faq_subcategorias_nome, q.faq_questoes_id`
  );
  const categorias = [...groupFaq(linhas).entries()];
  const comPerguntas = categorias.filter(([, c]) => [...c.subcategorias.values()].some((s) => s.perguntas.length));
  log(`FAQ: ${categorias.length} category(ies), ${comPerguntas.length} with question(s)`);
  if (!comPerguntas.length) return;

  const faqId = await upsertPagina(ctx, {
    externalId: "faq",
    name: "FAQ",
    html: "<p>Frequently asked questions brought from the service desk, one page per category.</p>",
    parentId: null,
    sortOrder: 20_000,
  });
  for (const [ordem, [id, categoria]] of comPerguntas.entries()) {
    const html = buildFaqCategoriaHtml([...categoria.subcategorias.values()]);
    await upsertPagina(ctx, {
      externalId: `faq-categoria-${id}`,
      name: categoria.nome,
      html,
      parentId: faqId,
      sortOrder: (ordem + 1) * 10_000,
    });
    log(`  page "${categoria.nome}"`);
  }
}

/** Owner of the imported pages: the person given or the oldest admin of the workspace. */
async function findDonoDaImportacao(workspaceId: string): Promise<string> {
  const email = process.env.IMPORT_OWNER_EMAIL;
  if (email) {
    const usuario = await prisma.user.findFirst({ where: { email }, select: { id: true } });
    if (!usuario) throw new Error(`User ${email} not found.`);
    return usuario.id;
  }
  const admin = await prisma.workspaceMember.findFirst({
    where: { workspaceId, role: { gte: 20 }, isActive: true, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { memberId: true },
  });
  if (!admin) throw new Error("The workspace has no administrator; provide IMPORT_OWNER_EMAIL.");
  return admin.memberId;
}

async function main() {
  log(`Start${DRY_RUN ? " (DRY RUN)" : ""}: workspace "${WORKSPACE_SLUG}"`);
  const ws = await prisma.workspace.findFirst({ where: { slug: WORKSPACE_SLUG, deletedAt: null } });
  if (!ws) throw new Error(`Workspace "${WORKSPACE_SLUG}" not found.`);
  const ctx: Contexto = { workspaceId: ws.id, ownerId: await findDonoDaImportacao(ws.id), mysql: await connectMysql() };
  try {
    if (!SKIP_DISCO) await importDisco(ctx);
    if (!SKIP_FAQ) await importFaq(ctx);
  } finally {
    await ctx.mysql?.end();
    await prisma.$disconnect();
  }
  log("Done.");
}

await main();
