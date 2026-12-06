/**
 * Trail of changes to the ticket body.
 *
 * Product rule: anyone with permission rewrites the description — what
 * stays recorded is the trail. Before the new description goes in, the PREVIOUS state
 * (`description_html`, `description_json`, `name`) becomes a row in
 * `issue_versions` with who changed it and when. That table feeds the
 * "Last edited by…" picker and the version restore.
 *
 * The check is by CONTENT, not by the presence of the field: resending the SAME
 * description along with a state change is not a change and creates no version.
 * Without that, any client that returned the whole ticket in the PATCH
 * would fill the history with identical versions.
 *
 * VOLUME. The editor autosaves every ~1.5 s of typing: one version per
 * autosave would fill the table (there are 51 thousand tickets in production). Consecutive
 * writes by the SAME author within a 10-minute window count as a
 * single editing session — the first version of the session already stores the "before", the
 * following ones add nothing. A different author always opens a new session, which
 * is exactly the case the product owner wants to see. It is the same
 * grouping as the legacy Django (`track_page_version`: 600 s per user, with
 * history pruning).
 */
import prisma from "@db";

/** Two writes by the same author within this window are the same edit. */
export const JANELA_DE_SESSAO_MS = 600_000;

/** How many versions each ticket keeps; the oldest are pruned. */
export const VERSOES_MANTIDAS = 20;

/** What the trail needs to know about the ticket already stored. */
export type ChamadoAntesDoPatch = {
  id: string;
  workspaceId: string;
  projectId: string;
  name?: string | null;
  descriptionHtml?: string | null;
  descriptionStripped?: string | null;
  descriptionJson?: unknown;
  priority?: string | null;
  stateId?: string | null;
  startDate?: Date | null;
  targetDate?: Date | null;
  isDraft?: boolean | null;
  completedAt?: Date | null;
  archivedAt?: Date | null;
};

type Corpo = Record<string, unknown> | null | undefined;

const texto = (valor: unknown): string => (valor === null || valor === undefined ? "" : String(valor));

const json = (valor: unknown): string => (valor === null || valor === undefined ? "" : JSON.stringify(valor));

/**
 * PATCH fields that write the ticket body, and how to compare each one with
 * what is stored. `description` is the legacy name of the JSON — creation accepts
 * both names, so the comparison does too.
 */
const CAMPOS_DO_CORPO: Record<string, (antes: ChamadoAntesDoPatch, enviado: unknown) => boolean> = {
  description_html: (antes, enviado) => texto(enviado) !== texto(antes.descriptionHtml),
  description_stripped: (antes, enviado) => texto(enviado) !== texto(antes.descriptionStripped),
  description_json: (antes, enviado) => json(enviado) !== json(antes.descriptionJson),
  description: (antes, enviado) => json(enviado) !== json(antes.descriptionJson),
};

/** `true` when the request actually CHANGES the stored description. */
export function descricaoMudou(antes: ChamadoAntesDoPatch | null | undefined, corpo: Corpo): boolean {
  if (!antes || !corpo) return false;
  return Object.entries(CAMPOS_DO_CORPO).some(
    ([campo, mudou]) => corpo[campo] !== undefined && mudou(antes, corpo[campo]),
  );
}

/**
 * Automatic save by the editor, not a human edit.
 *
 * When opening a ticket with legacy HTML, the editor normalizes the content and fires
 * a PATCH on its own, marked with `skip_activity`. That PATCH is not anyone's
 * change: it creates no version and does not enter the trail.
 */
export function ehGravacaoAutomatica(corpo: Corpo): boolean {
  const marca = corpo?.skip_activity;
  return marca === true || marca === "true";
}

/** Is the last version (of the ticket or the page) still in this author's editing session? */
export const isMesmaSessao = (versao: {ownedById: string | null; lastSavedAt: Date} | null, autorId: string): boolean => {
  if (!versao || versao.ownedById !== autorId) return false;
  return Date.now() - versao.lastSavedAt.getTime() <= JANELA_DE_SESSAO_MS;
};

/** Keeps only the most recent `VERSOES_MANTIDAS`, like the legacy Django. */
async function podarHistorico(issueId: string): Promise<void> {
  const excedentes = await prisma.issueVersion.findMany({
    where: {issueId},
    orderBy: {lastSavedAt: "desc"},
    skip: VERSOES_MANTIDAS,
    select: {id: true},
  });
  if (!excedentes.length) return;
  await prisma.issueVersion.deleteMany({where: {id: {in: excedentes.map((v) => v.id)}}});
}

/**
 * Stores the previous state of the ticket before the description is rewritten.
 *
 * Returns `true` when it opened a new version — it is the signal that the change
 * should also enter the activity trail. `false` when there was nothing to
 * record (same description, automatic save, or the session of the same author
 * that already has their version).
 */
export async function registrarVersaoDaDescricao(params: {
  antes: ChamadoAntesDoPatch | null | undefined;
  corpo: Corpo;
  autorId: string;
}): Promise<boolean> {
  const {antes, corpo, autorId} = params;
  if (!antes) return false;
  if (ehGravacaoAutomatica(corpo)) return false;
  if (!descricaoMudou(antes, corpo)) return false;

  const ultima = await prisma.issueVersion.findFirst({
    where: {issueId: antes.id},
    orderBy: {lastSavedAt: "desc"},
    select: {ownedById: true, lastSavedAt: true},
  });
  if (isMesmaSessao(ultima, autorId)) return false;

  await prisma.issueVersion.create({
    data: {
      issueId: antes.id,
      workspaceId: antes.workspaceId,
      projectId: antes.projectId,
      ownedById: autorId,
      lastSavedAt: new Date(),
      name: antes.name ?? null,
      descriptionHtml: antes.descriptionHtml ?? null,
      descriptionJson: (antes.descriptionJson ?? undefined) as any,
      priority: antes.priority ?? null,
      stateId: antes.stateId ?? null,
      startDate: antes.startDate ?? null,
      targetDate: antes.targetDate ?? null,
      isDraft: antes.isDraft ?? null,
      completedAt: antes.completedAt ?? null,
      archivedAt: antes.archivedAt ?? null,
    },
  });

  await podarHistorico(antes.id);
  return true;
}

/**
 * Serialization of the versions for the frontend (`TDescriptionVersion`).
 *
 * The three read routes — ticket, work-items alias and triage — return
 * exactly the same shape; without a single place, each one invented fields that the
 * model does not have (`updatedAt`, `descriptionStripped`).
 */
export function serializarVersao(versao: any, escopo: {issueId: string; workspaceId: string; projectId: string}) {
  const gravadaEm = versao.lastSavedAt ?? versao.createdAt;
  return {
    id: versao.id,
    issue: escopo.issueId,
    workspace: escopo.workspaceId,
    project: escopo.projectId,
    description: versao.descriptionJson ?? null,
    description_html: versao.descriptionHtml ?? "<p></p>",
    description_stripped: "",
    description_binary: null,
    name: versao.name ?? null,
    owned_by: versao.ownedById ?? null,
    created_by: versao.ownedById ?? null,
    updated_by: versao.ownedById ?? null,
    created_at: versao.createdAt?.toISOString() ?? null,
    updated_at: gravadaEm?.toISOString() ?? null,
    last_saved_at: gravadaEm?.toISOString() ?? null,
  };
}
