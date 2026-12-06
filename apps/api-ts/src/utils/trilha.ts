/**
 * Ticket activity trail (`issue_activities`) in the shape the screen reads
 * (`IIssueActivity`, snake_case).
 *
 * The profile ("Your work") returned the RAW Prisma object: in camelCase the
 * author vanished (avatar "?" and empty name) and the sentence came out truncated, because
 * `new_value` arrived `undefined` — "set the state to" with nothing after.
 *
 * `IssueActivity` only stores the author and project IDs (there is no relation in the
 * schema), so the references are loaded in batch by `readReferenciasDaTrilha`
 * — one query per collection, never one per row.
 */
import prisma from "@db";
import { isoDate } from "@utils/serialize";

/**
 * Internal trail markers: they exist so the system can find itself again
 * (replica idempotency, dismissed answer in the portal) and have no sentence for
 * the user. On screen they showed up as a single row with only the avatar.
 */
const CAMPOS_INTERNOS = ["portal_resposta", "intake_replica"];

/** Prisma filter that removes the internal markers from the displayed trail. */
export const withoutMarcadorInterno = { field: { notIn: CAMPOS_INTERNOS } };

/** The ticket cited by the sentence, for the link "PROJ-12 Title". */
export const ATIVIDADE_INCLUDE = {
  issue: { select: { id: true, name: true, sequenceId: true, priority: true, descriptionHtml: true } },
} as const;

const AUTOR_SELECT = {
  id: true,
  displayName: true,
  firstName: true,
  lastName: true,
  email: true,
  avatarUrl: true,
  isBotUser: true,
} as const;

const PROJETO_SELECT = { id: true, name: true, identifier: true, iconProp: true } as const;

type Autor = { [K in keyof typeof AUTOR_SELECT]: unknown };
type Projeto = { [K in keyof typeof PROJETO_SELECT]: unknown };

export type ReferenciasDaTrilha = {
  autores: Map<string, Autor>;
  projetos: Map<string, Projeto>;
  workspace: { id: string; name: string; slug: string };
};

const idsUnicos = (valores: (string | null | undefined)[]): string[] => [
  ...new Set(valores.filter((v): v is string => !!v)),
];

/** Author and project of all rows at once (the model only stores the ids). */
export async function readReferenciasDaTrilha(
  atividades: { actorId?: string | null; projectId?: string | null }[],
  workspace: { id: string; name: string; slug: string }
): Promise<ReferenciasDaTrilha> {
  const [autores, projetos] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: idsUnicos(atividades.map((a) => a.actorId)) } },
      select: AUTOR_SELECT,
    }),
    prisma.project.findMany({
      where: { id: { in: idsUnicos(atividades.map((a) => a.projectId)) } },
      select: PROJETO_SELECT,
    }),
  ]);
  return {
    autores: new Map(autores.map((a) => [a.id, a as Autor])),
    projetos: new Map(projetos.map((p) => [p.id, p as Projeto])),
    workspace,
  };
}

function buildAutor(autor: Autor | undefined) {
  if (!autor) return null;
  const a = autor as Record<string, any>;
  return {
    id: a.id,
    display_name: a.displayName ?? "",
    first_name: a.firstName ?? "",
    last_name: a.lastName ?? "",
    email: a.email ?? "",
    avatar_url: a.avatarUrl ?? null,
    is_bot: a.isBotUser ?? false,
  };
}

function buildProjeto(projeto: Projeto | undefined) {
  if (!projeto) return null;
  const p = projeto as Record<string, any>;
  return { id: p.id, name: p.name, identifier: p.identifier, logo_props: p.iconProp ?? {} };
}

function buildChamado(issue: Record<string, any> | null | undefined) {
  if (!issue) return null;
  return {
    id: issue.id,
    name: issue.name,
    sequence_id: issue.sequenceId ?? 0,
    priority: issue.priority ?? null,
    description_html: issue.descriptionHtml ?? "<p></p>",
    type_id: null,
  };
}

/** One trail row in the shape of `IIssueActivity`. */
export function serializeAtividade(a: any, refs: ReferenciasDaTrilha): Record<string, unknown> {
  return {
    id: a.id,
    workspace: a.workspaceId ?? null,
    workspace_detail: refs.workspace,
    project: a.projectId ?? null,
    project_detail: buildProjeto(refs.projetos.get(a.projectId)),
    issue: a.issueId ?? null,
    issue_detail: buildChamado(a.issue),
    actor: a.actorId ?? null,
    actor_detail: buildAutor(refs.autores.get(a.actorId)),
    verb: a.verb,
    field: a.field ?? null,
    old_value: a.oldValue ?? null,
    new_value: a.newValue ?? null,
    // The trail does not store the target id (label, cycle, module, assignee);
    // the screen uses the identifier only to color the pill and build the link.
    old_identifier: null,
    new_identifier: null,
    comment: a.comment ?? "",
    epoch: a.epoch ?? null,
    issue_comment: a.issueCommentId ?? null,
    attachments: [],
    created_at: isoDate(a.createdAt),
    updated_at: isoDate(a.updatedAt),
    created_by: a.actorId ?? null,
    updated_by: a.actorId ?? null,
  };
}

/** Serializes the whole page, loading author and project in batch. */
export async function serializeTrilha(
  atividades: any[],
  workspace: { id: string; name: string; slug: string }
): Promise<Record<string, unknown>[]> {
  const refs = await readReferenciasDaTrilha(atividades, workspace);
  return atividades.map((a) => serializeAtividade(a, refs));
}
