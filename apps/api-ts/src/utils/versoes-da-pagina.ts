/**
 * History of page content (system and wiki).
 *
 * Content almost always arrives through the `live` server, which writes
 * `/description/` at every typing pause. Before, a version was only born on the
 * page PATCH (title), so the history of a page edited by several
 * hands stayed empty. Now, before the new HTML goes in, the PREVIOUS one becomes a
 * row in `page_versions` with who changed it.
 *
 * Same session rule as the ticket body (`@utils/versoes-da-descricao`):
 * consecutive writes by the same author within the window are ONE edit; a different
 * author always opens a new version. The history is pruned to the most recent.
 */
import prisma from "@db";
import { isMesmaSessao } from "@utils/versoes-da-descricao";

/** How many versions each page keeps; the oldest are pruned. */
export const VERSOES_DA_PAGINA_MANTIDAS = 20;

/** Empty editor content: not worth a version. */
const CONTEUDO_VAZIO = new Set(["", "<p></p>"]);

export type PaginaAntesDaGravacao = {
  id: string;
  workspaceId: string;
  descriptionHtml: string | null;
  descriptionStripped: string | null;
  descriptionJson: unknown;
};

/** `true` when it is worth keeping the previous content before writing `htmlNovo`. */
export function isConteudoAlterado(antes: PaginaAntesDaGravacao, htmlNovo: string | undefined): boolean {
  if (htmlNovo === undefined) return false;
  const anterior = antes.descriptionHtml ?? "";
  if (CONTEUDO_VAZIO.has(anterior.trim())) return false;
  return anterior !== htmlNovo;
}

async function prunePageVersions(pageId: string): Promise<void> {
  const excedentes = await prisma.pageVersion.findMany({
    where: { pageId },
    orderBy: { lastSavedAt: "desc" },
    skip: VERSOES_DA_PAGINA_MANTIDAS,
    select: { id: true },
  });
  if (!excedentes.length) return;
  await prisma.pageVersion.deleteMany({ where: { id: { in: excedentes.map((v) => v.id) } } });
}

/**
 * Stores the page's previous content, if it is a real change and not the
 * same session of the same author. The history is auxiliary: a failure here does not
 * take down the user's write.
 */
export async function savePageVersion(params: {
  antes: PaginaAntesDaGravacao;
  htmlNovo: string | undefined;
  autorId: string;
}): Promise<void> {
  const { antes, htmlNovo, autorId } = params;
  if (!isConteudoAlterado(antes, htmlNovo)) return;

  const ultima = await prisma.pageVersion.findFirst({
    where: { pageId: antes.id },
    orderBy: { lastSavedAt: "desc" },
    select: { ownedById: true, lastSavedAt: true },
  });
  if (isMesmaSessao(ultima, autorId)) return;

  await prisma.pageVersion
    .create({
      data: {
        pageId: antes.id,
        workspaceId: antes.workspaceId,
        ownedById: autorId,
        lastSavedAt: new Date(),
        descriptionHtml: antes.descriptionHtml,
        descriptionStripped: antes.descriptionStripped,
        descriptionJson: (antes.descriptionJson ?? undefined) as any,
      },
    })
    .then(() => prunePageVersions(antes.id))
    .catch(() => undefined);
}
