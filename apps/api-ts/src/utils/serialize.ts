// Shared serialization helpers — converts Prisma camelCase to frontend snake_case
import { formatNumeroDoChamado } from "@utils/numero-do-chamado";
import { isDevolvido } from "@modules/solicitacao/devolucao-a-triagem.rules";
import { buildSolicitacaoDoChamado } from "@utils/solicitacao-de-origem";

export function isoDate(d: any): string | null {
  if (!d) return null;
  return d instanceof Date ? d.toISOString() : String(d);
}

export function dateOnly(d: any): string | null {
  const s = isoDate(d);
  return s ? s.split("T")[0] : null;
}

/**
 * Ticket due date — FULL ISO, with time.
 *
 * It was `dateOnly`, and the cut discarded exactly what the SLA computed:
 * "due today at 2pm" reached the screen as "due today". Demands of a few
 * hours became indistinguishable from whole-day ones. See @utils/prazo.
 */
export const vencimento = isoDate;

export const ISSUE_INCLUDE = {
  state: { select: { id: true, name: true, color: true, group: true } },
  assignees: { where: { deletedAt: null }, select: { assigneeId: true } },
  labels: { where: { deletedAt: null }, select: { labelId: true } },
  entity: { select: { id: true, name: true, entityType: true } },
} as const;

/** The ticket on the other side of "Change system", with what the badge needs for the link. */
const CHAMADO_MOVIDO_SELECT = {
  select: { id: true, projectId: true, sequenceId: true, project: { select: { identifier: true } } },
} as const;

/**
 * Include of the GET of ONE ticket (by id and by identifier): the full
 * record, with what the listings do not need to load. The originating request
 * (@utils/solicitacao-de-origem) and both sides of "Change system".
 */
export const ISSUE_BY_ID_INCLUDE = {
  ...ISSUE_INCLUDE,
  movedTo: CHAMADO_MOVIDO_SELECT,
  movedFrom: CHAMADO_MOVIDO_SELECT,
  createdBy: { select: { displayName: true } },
  portalRequest: { select: { account: { select: { name: true } } } },
  intakeIssues: {
    where: { deletedAt: null },
    orderBy: { createdAt: "asc" },
    take: 1,
    select: {
      id: true,
      createdAt: true,
      source: true,
      deletedAt: true,
      createdById: true,
      status: true,
      vistoPeloSolicitanteEm: true,
    },
  },
  moduleIssues: { where: { deletedAt: null }, take: 1, select: { module: { select: { name: true } } } },
  versions: { orderBy: { lastSavedAt: "asc" }, take: 1, select: { descriptionHtml: true, name: true } },
  activities: {
    where: { field: "priority", deletedAt: null },
    orderBy: { createdAt: "asc" },
    take: 1,
    select: { oldValue: true },
  },
} as const;

function serializeChamadoMovido(chamado: any) {
  if (!chamado) return null;
  return {
    id: chamado.id,
    project_id: chamado.projectId,
    sequence_id: chamado.sequenceId,
    project_identifier: chamado.project?.identifier ?? null,
  };
}

/**
 * Fields that only the GET of one ticket loads. They only enter the response when the
 * relation came in the include: in the listings the key stays out and does not erase
 * what the detail already stored in the screen.
 */
function serializeOrigemDoChamado(issue: any): Record<string, unknown> {
  if (!("movedTo" in issue)) return {};
  return {
    moved_to_issue: serializeChamadoMovido(issue.movedTo),
    moved_from_issue: serializeChamadoMovido(issue.movedFrom),
    solicitacao: buildSolicitacaoDoChamado(issue),
  };
}

export function serializeIssue(issue: any): Record<string, unknown> {
  return {
    id: issue.id,
    sequence_id: issue.sequenceId ?? 0,
    name: issue.name,
    sort_order: issue.sortOrder ?? 65535,

    state_id: issue.stateId ?? null,
    priority: issue.priority ?? "none",
    label_ids: issue.labels?.map((l: any) => l.labelId) ?? [],
    assignee_ids: issue.assignees?.map((a: any) => a.assigneeId) ?? [],
    // `estimate_point` is the ID of the EstimatePoint (IIssue in @plane/types), not the
    // loose number in `Issue.point`, which came from the service desk and is something else.
    estimate_point: issue.estimatePointId ?? null,

    sub_issues_count: 0,
    attachment_count: 0,
    link_count: 0,

    project_id: issue.projectId ?? null,
    workspace_id: issue.workspaceId ?? null,
    parent_id: issue.parentId ?? null,
    cycle_id: null,
    module_ids: [],
    type_id: null,

    created_at: isoDate(issue.createdAt),
    updated_at: isoDate(issue.updatedAt),
    // `start_date` remains a pure date: it is the day the work starts, not
    // an instant. Only the due date needed a time.
    start_date: dateOnly(issue.startDate),
    target_date: vencimento(issue.targetDate),
    completed_at: isoDate(issue.completedAt),
    archived_at: isoDate(issue.archivedAt),

    created_by: issue.createdById ?? null,
    updated_by: issue.updatedById ?? null,

    is_draft: issue.isDraft ?? false,
    is_epic: false,
    is_intake: false,

    description_html: issue.descriptionHtml ?? "<p></p>",
    description_stripped: issue.descriptionStripped ?? "",
    description: issue.descriptionJson ?? null,

    state__group: issue.state?.group ?? null,
    state__color: issue.state?.color ?? null,
    state__name: issue.state?.name ?? null,
    // Returned to Quality and still in triage: the card outline (see devolucao-a-triagem.rules).
    is_devolvido: isDevolvido({ devolvidoEm: issue.devolvidoEm ?? null, grupoDaEtapa: issue.state?.group }),

    entity_id: issue.entityId ?? null,
    entity: issue.entity
      ? { id: issue.entity.id, name: issue.entity.name, entity_type: issue.entity.entityType }
      : null,

    legacy_ticket_number: issue.legacyTicketNumber ?? null,
    ticket_number: formatNumeroDoChamado(issue),
    // Only routes that know who is asking fill it in (see @utils/chamado-nao-lido).
    is_unread: issue.isUnread ?? false,
    ...serializeOrigemDoChamado(issue),
  };
}

/**
 * Workspace draft in the `TWorkspaceDraftIssue` format. The /drafts
 * screen hides the row without `project_id`: with the raw Prisma object the
 * header counted the drafts and the list stayed EMPTY.
 */
export function serializeDraftIssue(draft: any): Record<string, unknown> {
  return {
    id: draft.id,
    name: draft.name,
    sort_order: 65535,
    state_id: draft.stateId ?? null,
    priority: draft.priority ?? "none",
    label_ids: [],
    assignee_ids: [],
    estimate_point: null,
    project_id: draft.projectId ?? null,
    workspace_id: draft.workspaceId ?? null,
    parent_id: null,
    cycle_id: null,
    module_ids: [],
    start_date: dateOnly(draft.startDate),
    target_date: vencimento(draft.targetDate),
    completed_at: null,
    created_at: isoDate(draft.createdAt),
    updated_at: isoDate(draft.updatedAt),
    created_by: draft.createdById ?? null,
    updated_by: null,
    is_draft: true,
    type_id: draft.typeId ?? null,
    description_html: draft.descriptionHtml ?? "<p></p>",
    description: draft.descriptionJson ?? null,
  };
}

// Include shape for comments so serializeComment can build actor_detail.
// `issue.portalRequest.account` names the comment that the customer wrote
// through the portal: it has no `actor` (the portal account is not a Plane user).
export const COMMENT_INCLUDE = {
  actor: {
    select: {
      id: true,
      displayName: true,
      firstName: true,
      lastName: true,
      email: true,
      avatar: true,
      avatarUrl: true,
    },
  },
  issue: { select: { portalRequest: { select: { account: { select: { name: true } } } } } },
} as const;

/** Mark of the comment written by the customer in the portal (see `modules/portal/conversa`). */
const MARCA_DO_CLIENTE_DO_PORTAL = "portal_cliente";

/** The "author" the screen draws on the portal customer's comment. */
function buildAutorDoPortal(c: any) {
  if (c.actor || c.externalSource !== MARCA_DO_CLIENTE_DO_PORTAL) return c.actor;
  const conta = c.issue?.portalRequest?.account?.name ?? "Customer";
  return {
    id: "",
    displayName: `${conta} (customer)`,
    firstName: conta,
    lastName: "",
    email: "",
    avatar: "",
    avatarUrl: null,
  };
}

export function serializeComment(c: any): Record<string, unknown> {
  const a = buildAutorDoPortal(c);
  return {
    id: c.id,
    workspace: c.workspaceId ?? null,
    project: c.projectId ?? null,
    issue: c.issueId ?? null,
    actor: c.actorId ?? null,
    actor_detail: a
      ? {
          id: a.id,
          display_name: a.displayName ?? "",
          first_name: a.firstName ?? "",
          last_name: a.lastName ?? "",
          email: a.email ?? "",
          avatar: a.avatar ?? "",
          avatar_url: a.avatarUrl ?? null,
        }
      : null,
    created_at: isoDate(c.createdAt),
    updated_at: isoDate(c.updatedAt),
    edited_at: isoDate(c.editedAt),
    created_by: c.createdById ?? null,
    updated_by: c.updatedById ?? null,
    attachments: [],
    comment_reactions: [],
    comment_stripped: c.commentStripped ?? "",
    comment_html: c.commentHtml ?? "<p></p>",
    comment_json: c.commentJson ?? null,
    external_id: c.externalId ?? null,
    external_source: c.externalSource ?? null,
    access: c.access ?? "INTERNAL",
    parent: c.parentId ?? null,
  };
}

export function serializeState(s: any): Record<string, unknown> {
  return {
    id: s.id,
    name: s.name,
    color: s.color,
    group: s.group,
    description: s.description ?? "",
    sequence: s.sequence,
    default: s.default,
    slug: s.slug,
    order: s.sequence,
    project_id: s.projectId,
    workspace_id: s.workspaceId,
    created_at: isoDate(s.createdAt),
    updated_at: isoDate(s.updatedAt),
  };
}

export function serializeLabel(l: any): Record<string, unknown> {
  return {
    id: l.id,
    name: l.name,
    color: l.color ?? "",
    description: l.description ?? "",
    parent: l.parentId ?? null,
    sla_hours: l.slaHours ?? null,
    sort_order: l.sortOrder ?? 65535,
    project_id: l.projectId,
    workspace_id: l.workspaceId,
    created_at: isoDate(l.createdAt),
    updated_at: isoDate(l.updatedAt),
  };
}

export function serializeModule(mod: any): Record<string, unknown> {
  const totalIssues = mod._count?.moduleIssues ?? 0;
  return {
    id: mod.id,
    name: mod.name,
    description: mod.description ?? "",
    description_html: null,
    description_text: null,

    workspace_id: mod.workspaceId,
    project_id: mod.projectId,
    lead_id: mod.leadId ?? null,
    member_ids: mod.members?.map((m: any) => m.memberId) ?? [],

    status: mod.status ?? "backlog",
    archived_at: isoDate(mod.archivedAt),
    start_date: dateOnly(mod.startDate),
    target_date: dateOnly(mod.targetDate),

    created_at: isoDate(mod.createdAt),
    updated_at: isoDate(mod.updatedAt),
    created_by: mod.createdById ?? null,
    updated_by: mod.updatedById ?? null,

    is_favorite: false,
    sort_order: mod.sortOrder ?? 65535,

    view_props: { filters: {} },
    link_module:
      mod.links?.map((l: any) => ({
        id: l.id,
        url: l.url,
        title: l.title,
        created_at: isoDate(l.createdAt),
      })) ?? [],

    total_issues: totalIssues,
    completed_issues: mod.completedIssues ?? 0,
    backlog_issues: mod.backlogIssues ?? 0,
    started_issues: mod.startedIssues ?? 0,
    unstarted_issues: mod.unstartedIssues ?? 0,
    cancelled_issues: mod.cancelledIssues ?? 0,

    // Sums of the estimate points of the module's tickets (see
    // modules/module/index.ts). Before they were fixed zeros, and the progress bar
    // by points was born empty even with the whole module estimated.
    backlog_estimate_points: mod.backlogEstimatePoints ?? 0,
    started_estimate_points: mod.startedEstimatePoints ?? 0,
    unstarted_estimate_points: mod.unstartedEstimatePoints ?? 0,
    cancelled_estimate_points: mod.cancelledEstimatePoints ?? 0,
    total_estimate_points: mod.totalEstimatePoints ?? 0,
    completed_estimate_points: mod.completedEstimatePoints ?? 0,
  };
}

// Include shape for the time log, so serializeTimeLog builds member_detail.
export const TIME_LOG_INCLUDE = {
  member: { select: { id: true, displayName: true } },
} as const;

/**
 * Ticket time log.
 *
 * The screen reads `duration_minutes` and `logged_date`; returning the raw Prisma object
 * delivered `durationMinutes`/`loggedDate` and the card showed up as
 * "NaNh NaNm · Invalid Date" — the field arrives `undefined` with no error at all.
 */
export function serializeTimeLog(log: any): Record<string, unknown> {
  const m = log.member;
  return {
    id: log.id,
    issue_id: log.issueId ?? null,
    project_id: log.projectId ?? null,
    workspace_id: log.workspaceId ?? null,
    member_id: log.memberId ?? null,
    member_detail: m ? { id: m.id, display_name: m.displayName ?? "" } : null,
    // Pure date: the log is of the day, not an instant. Sending ISO with a time would make the
    // screen go back a day in negative time zones.
    logged_date: dateOnly(log.loggedDate),
    duration_minutes: log.durationMinutes ?? 0,
    description: log.description ?? null,
    is_approved: log.isApproved ?? false,
    approved_by: log.approvedById ?? null,
    created_at: isoDate(log.createdAt),
    updated_at: isoDate(log.updatedAt),
    created_by: log.createdById ?? null,
  };
}
