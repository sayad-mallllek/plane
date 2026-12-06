/**
 * work-items = alias for issues
 * The frontend uses EIssueServiceType.WORK_ITEMS = "work-items" as the service type
 * for description-versions and other endpoints. This module re-exports the issue handlers
 * under the /work-items/ prefix.
 */
import Elysia from "elysia";
import { authPlugin } from "@middleware/auth";
import prisma from "@db";
import { getWorkspaceOrFail, getProjectOrFail } from "@utils/workspace";
import { serializeIssue, ISSUE_BY_ID_INCLUDE, ISSUE_INCLUDE } from "@utils/serialize";
import { paginate } from "@utils/pagination";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit } from "@utils/audit";
import { serializarVersao } from "@utils/versoes-da-descricao";

/**
 * Quebra "ESIC-150" em {identificadorDoProjeto: "ESIC", sequencia: 150}.
 *
 * The split happens on the LAST hyphen because the project identifier may
 * contain hyphens ("SIART-WEB-150"); only the numeric suffix is the sequence.
 * Returns null when there is no numeric suffix: the request is invalid, not 404.
 */
function separarIdentificador(bruto: string): { identificadorDoProjeto: string; sequencia: number } | null {
  const partes = /^(.+)-(\d{1,10})$/.exec(decodeURIComponent(bruto).trim());
  if (!partes) return null;
  return { identificadorDoProjeto: partes[1], sequencia: Number(partes[2]) };
}

export const workItemModule = new Elysia({ prefix: "/workspaces/:slug/projects/:project_id/work-items" })
  .use(authPlugin)

  // ── Alias: proxy GET to issues ─────────────────────────────────────────────
  .get("/", async ({ params: { slug, project_id }, user, query }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    const where: any = { projectId: project_id, deletedAt: null, isDraft: false };
    const orderBy: any = { updatedAt: "desc" };
    return paginate({
      query: (skip, take) => prisma.issue.findMany({ where, skip, take, include: ISSUE_INCLUDE, orderBy }),
      count: () => prisma.issue.count({ where }),
      cursor: (query as any).cursor as string | undefined,
      transform: (items) => items.map(serializeIssue),
    });
  })

  // ── Description versions ──────────────────────────────────────────────────
  // Paginated envelope, same as the tickets module: the selector reads `results`.
  .get("/:issue_id/description-versions/", async ({ params: { slug, project_id, issue_id }, user, query }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    const where = { issueId: issue_id };
    return paginate({
      query: (skip, take) => prisma.issueVersion.findMany({ where, orderBy: { lastSavedAt: "desc" }, skip, take }),
      count: () => prisma.issueVersion.count({ where }),
      cursor: (query as any).cursor as string | undefined,
      transform: (versions) =>
        versions.map((v: any) => serializarVersao(v, { issueId: issue_id, workspaceId: ws.id, projectId: project_id })),
    });
  })

  .get("/:issue_id/description-versions/:version_id/", async ({ params: { slug, project_id, issue_id, version_id }, user, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await getProjectOrFail(ws.id, project_id, user.id);
    const v = await prisma.issueVersion.findFirst({ where: { id: version_id, issueId: issue_id } });
    if (!v) { set.status = 404; return { detail: "Not found." }; }
    return serializarVersao(v, { issueId: issue_id, workspaceId: ws.id, projectId: project_id });
  });

/**
 * Resolves the readable identifier ("ESIC-150") to the ticket.
 *
 * It is the endpoint behind the frontend route /:espaco/browse/:identificador/, which
 * is the link used in notifications and emails. Without it, every notification
 * link lands on the "ticket does not exist" screen.
 *
 * Equivalent to the legacy Django IssueDetailIdentifierEndpoint:
 * workspaces/<slug>/work-items/<project_identifier>-<issue_identifier>/
 */
export const workItemPorIdentificadorModule = new Elysia({ prefix: "/workspaces/:slug/work-items" })
  .use(authPlugin)

  .get("/:identificador/", async ({ params: { slug, identificador }, user, set, headers }) => {
    const ws = await getWorkspaceOrFail(slug);

    const partes = separarIdentificador(identificador);
    if (!partes) {
      set.status = 400;
      return { detail: "Invalid ticket identifier." };
    }

    // The project identifier is typed/pasted in any case ("esic-150"),
    // so the comparison ignores case, as in Django (identifier__iexact).
    const projeto = await prisma.project.findFirst({
      where: {
        workspaceId: ws.id,
        deletedAt: null,
        identifier: { equals: partes.identificadorDoProjeto, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (!projeto) {
      set.status = 404;
      return { detail: "Ticket not found." };
    }

    // Check permission only after knowing the project exists: a non-member
    // gets 403 (getProjectOrFail), not a 404 that hides the reason.
    await getProjectOrFail(ws.id, projeto.id, user.id);

    const chamado = await prisma.issue.findFirst({
      where: { projectId: projeto.id, sequenceId: partes.sequencia, deletedAt: null },
      include: ISSUE_BY_ID_INCLUDE,
    });
    if (!chamado) {
      set.status = 404;
      return { detail: "Ticket not found." };
    }

    // LGPD: opening a ticket is data processing, so record who viewed it and from where,
    // same as the GET by id in modules/issue.
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ISSUE,
      entityId: chamado.id,
      action: AUDIT_ACTIONS.VIEW,
      actor: user,
      headers,
      metadata: { project_id: projeto.id, sequence_id: chamado.sequenceId },
    });

    // Requests in triage are redirected by the frontend to the intake
    // screen, so the flag must be filled in (the default serializer fixes false).
    return { ...serializeIssue(chamado), is_intake: (chamado as any).state?.group === "triage" };
  });
