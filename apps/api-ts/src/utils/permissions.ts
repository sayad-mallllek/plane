// Configurable roles and action matrix (permissions model v2).
//
// SINGLE SOURCE: `ACTION_CATALOG`. Each action is ONE line with key, pt-BR label,
// screen group, scope and the system roles that receive it by default. From it
// come `EProjectAction`, `ALL_ACTIONS`, `DEFAULT_ROLES`, the catalog the Roles
// screen draws (`GET /roles/actions/`) and the new actions that enter the roles
// already stored at boot (`mergeNewActions`). How to add an action:
// `.claude/permissoes-v2.md`.
//
// This is only the DEFAULT. The live configuration lives in `workflow_roles.permissions`
// (editable on screen) and in the per-person exceptions of `workspace_members`
// (`granted_actions` / `revoked_actions`). The runtime check lives in
// `utils/permission-checks.ts`; this module does not import `@db` so that the
// seed scripts and the chat (in tests) can import it.
//
// Actions of a module with its own screen (the chat) live in the module and enter here
// by spreading: still one line per action, just written there.
//
// Visibility: there is NO per-role cut. Whoever takes part in the project sees all
// tickets; what the role controls is what the person can DO and MOVE.

import {ACOES_DO_CHAT} from "@utils/acoes-do-chat";

/** System roles. The admin receives EVERY action, without needing to be listed. */
export type SystemRoleKey = "guest" | "atendimento" | "qualidade" | "ti" | "member" | "gestor_projeto" | "admin";

export type ActionScope = "project" | "workspace";

export type ActionDef = {
  key: string;
  label: string;
  /** Short explanation the Roles screen shows below the label (optional). */
  description?: string;
  group: string;
  /** `project`: read from the system membership; `workspace`: from the workspace membership. */
  scope: ActionScope;
  /** System roles that receive the action by default (the admin always receives it). */
  roles: readonly Exclude<SystemRoleKey, "admin">[];
};

const TODOS = ["guest", "atendimento", "qualidade", "ti", "member", "gestor_projeto"] as const;
const OPERAM = ["atendimento", "qualidade", "ti", "member", "gestor_projeto"] as const;
const ESCREVEM = ["qualidade", "ti", "member", "gestor_projeto"] as const;
const MEMBRO_E_GESTOR = ["member", "gestor_projeto"] as const;
const GESTOR = ["gestor_projeto"] as const;
const SO_ADMIN = [] as const;

const G = {
  CHAMADOS: "Tickets",
  RESPONSAVEIS: "Assignees, stages and priority",
  COMENTARIOS: "Comments",
  ANEXOS: "Attachments",
  SOLICITACOES: "Requests",
  ORGANIZACAO: "Work organization",
  SISTEMA: "System administration",
  ESPACO: "Workspace",
  CADASTROS: "Records and integrations",
  OUVIDORIA: "Ombudsman, anonymous reports and résumés",
  WIKI: "Wiki",
  POS_ATENDIMENTO: "After-service follow-up",
} as const;

// ONE LINE PER ACTION. The order is the order in which the Roles screen draws them.
export const ACTION_CATALOG = {
  ISSUE_VIEW: {key: "issue.view", label: "View tickets", group: G.CHAMADOS, scope: "project", roles: TODOS},
  ISSUE_CREATE: {key: "issue.create", label: "Create tickets", group: G.CHAMADOS, scope: "project", roles: ESCREVEM},
  ISSUE_EDIT_OWN: {key: "issue.edit.own", label: "Edit own tickets", group: G.CHAMADOS, scope: "project", roles: ESCREVEM},
  ISSUE_EDIT_ALL: {key: "issue.edit.all", label: "Edit any ticket", group: G.CHAMADOS, scope: "project", roles: ESCREVEM},
  ISSUE_DELETE_OWN: {key: "issue.delete.own", label: "Delete own tickets", group: G.CHAMADOS, scope: "project", roles: MEMBRO_E_GESTOR},
  ISSUE_DELETE_ALL: {key: "issue.delete.all", label: "Delete any ticket", group: G.CHAMADOS, scope: "project", roles: GESTOR},
  // Moves the ticket to another system (@modules/issue/alterar-sistema.service):
  // the old one goes to Canceled and a new one is born at the destination with everything.
  ISSUE_CHANGE_SYSTEM: {key: "issue.change_system", label: "Change the ticket system", description: "Moves the ticket to another system. The current one goes to Canceled and a new one is opened at the destination.", group: G.CHAMADOS, scope: "project", roles: ["ti", "gestor_projeto"]},
  // OBLIGATION action: when checked, the person comments on the ticket before changing the
  // stage (@modules/issue/movimentacao.rules). It comes checked for everyone so nothing
  // changes silently; unchecking is what waives it.
  ISSUE_REQUIRE_COMMENT_TO_MOVE: {key: "issue.require_comment_to_move", label: "Must comment before changing the stage", description: "When checked, the person can only change the ticket stage after commenting on it.", group: G.CHAMADOS, scope: "project", roles: TODOS},
  ISSUE_ASSIGN_SELF: {key: "issue.assign.self", label: "Assign self to a ticket", group: G.RESPONSAVEIS, scope: "project", roles: ESCREVEM},
  ISSUE_ASSIGN_OTHERS: {key: "issue.assign.others", label: "Assign other users", group: G.RESPONSAVEIS, scope: "project", roles: ["ti", "member", "gestor_projeto"]},
  STATE_MOVE_UNRESTRICTED: {key: "state.unrestricted", label: "Move to any stage", group: G.RESPONSAVEIS, scope: "project", roles: GESTOR},
  ISSUE_PRIORITY: {key: "issue.priority", label: "Change the ticket priority", group: G.RESPONSAVEIS, scope: "project", roles: GESTOR},
  COMMENT_READ: {key: "comment.read", label: "Read comments", group: G.COMENTARIOS, scope: "project", roles: TODOS},
  COMMENT_CREATE: {key: "comment.create", label: "Comment", group: G.COMENTARIOS, scope: "project", roles: OPERAM},
  COMMENT_EDIT_OWN: {key: "comment.edit.own", label: "Edit own comments", group: G.COMENTARIOS, scope: "project", roles: OPERAM},
  COMMENT_DELETE_OWN: {key: "comment.delete.own", label: "Delete own comments", group: G.COMENTARIOS, scope: "project", roles: OPERAM},
  COMMENT_DELETE_ALL: {key: "comment.delete.all", label: "Delete others' comments", group: G.COMENTARIOS, scope: "project", roles: GESTOR},
  ATTACHMENT_VIEW: {key: "attachment.view", label: "View attachments", group: G.ANEXOS, scope: "project", roles: TODOS},
  ATTACHMENT_UPLOAD: {key: "attachment.upload", label: "Upload attachments", group: G.ANEXOS, scope: "project", roles: OPERAM},
  ATTACHMENT_DELETE_OWN: {key: "attachment.delete.own", label: "Remove own attachments", group: G.ANEXOS, scope: "project", roles: OPERAM},
  ATTACHMENT_DELETE_ALL: {key: "attachment.delete.all", label: "Remove any attachment", group: G.ANEXOS, scope: "project", roles: GESTOR},
  INTAKE_CREATE: {key: "intake.create", label: "Open a ticket request", group: G.SOLICITACOES, scope: "project", roles: OPERAM},
  INTAKE_REVIEW: {key: "intake.review", label: "Triage requests (accept or refuse)", group: G.SOLICITACOES, scope: "project", roles: ["qualidade", "member", "gestor_projeto"]},
  // The urgent strip leads to the request with accept and refuse. It comes to all
  // roles at the owner's request (23/11/2026); the Roles screen adjusts.
  INTAKE_REVIEW_URGENT: {key: "intake.review_urgent", label: "Accept or refuse urgent request", description: "Applies to the request marked as urgent, even without triaging the others.", group: G.SOLICITACOES, scope: "project", roles: TODOS},
  CYCLE_MANAGE: {key: "cycle.manage", label: "Manage cycles", group: G.ORGANIZACAO, scope: "project", roles: ["ti", "member", "gestor_projeto"]},
  MODULE_MANAGE: {key: "module.manage", label: "Manage modules", group: G.ORGANIZACAO, scope: "project", roles: ["ti", "member", "gestor_projeto"]},
  LABEL_MANAGE: {key: "label.manage", label: "Manage labels", group: G.ORGANIZACAO, scope: "project", roles: MEMBRO_E_GESTOR},
  ESTIMATE_MANAGE: {key: "estimate.manage", label: "Manage estimates", group: G.ORGANIZACAO, scope: "project", roles: MEMBRO_E_GESTOR},
  VIEW_CREATE: {key: "view.create", label: "Create saved views", group: G.ORGANIZACAO, scope: "project", roles: ESCREVEM},
  PAGE_CREATE: {key: "page.create", label: "Create pages", group: G.ORGANIZACAO, scope: "project", roles: MEMBRO_E_GESTOR},
  MEMBER_MANAGE: {key: "member.manage", label: "Manage system members", group: G.SISTEMA, scope: "project", roles: GESTOR},
  STATE_MANAGE: {key: "state.manage", label: "Manage system stages", group: G.SISTEMA, scope: "project", roles: MEMBRO_E_GESTOR},
  STATE_DELETE: {key: "state.delete", label: "Delete system stages", group: G.SISTEMA, scope: "project", roles: SO_ADMIN},
  PROJECT_SETTINGS: {key: "project.settings", label: "System settings", group: G.SISTEMA, scope: "project", roles: MEMBRO_E_GESTOR},
  PROJECT_DELETE: {key: "project.delete", label: "Delete the system", group: G.SISTEMA, scope: "project", roles: SO_ADMIN},
  // The chat registers its own actions (@utils/acoes-do-chat).
  ...ACOES_DO_CHAT,
  PROJECT_CREATE: {key: "project.create", label: "Create systems", group: G.ESPACO, scope: "workspace", roles: GESTOR},
  REPORT_VIEW: {key: "report.view", label: "View reports and analytics", group: G.ESPACO, scope: "workspace", roles: MEMBRO_E_GESTOR},
  WORKSPACE_INVITE: {key: "workspace.invite", label: "Invite people", group: G.ESPACO, scope: "workspace", roles: MEMBRO_E_GESTOR},
  WORKSPACE_MEMBERS: {key: "workspace.members", label: "Manage workspace members", group: G.ESPACO, scope: "workspace", roles: SO_ADMIN},
  ROLE_MANAGE: {key: "role.manage", label: "Manage roles and permissions", group: G.ESPACO, scope: "workspace", roles: GESTOR},
  WORKSPACE_SETTINGS: {key: "workspace.settings", label: "Configure the workspace", group: G.ESPACO, scope: "workspace", roles: SO_ADMIN},
  AUDIT_VIEW: {key: "audit.view", label: "View the audit log", group: G.ESPACO, scope: "workspace", roles: SO_ADMIN},
  PAGE_MANAGE_ALL: {key: "page.manage.all", label: "Lock, archive and delete others' pages", group: G.ESPACO, scope: "workspace", roles: SO_ADMIN},
  MURAL_PUBLISH: {key: "mural.publish", label: "Post notes on the message board", group: G.ESPACO, scope: "workspace", roles: GESTOR},
  LABEL_SLA: {key: "label.sla", label: "Configure label due dates", group: G.ESPACO, scope: "workspace", roles: GESTOR},
  PANEL_MANAGE: {key: "panel.manage", label: "Manage TV panel keys", group: G.ESPACO, scope: "workspace", roles: SO_ADMIN},
  ENTITY_MANAGE: {key: "entity.manage", label: "Register entities", group: G.CADASTROS, scope: "workspace", roles: MEMBRO_E_GESTOR},
  ENTITY_FREEZE: {key: "entity.freeze", label: "Freeze and unfreeze entities", group: G.CADASTROS, scope: "workspace", roles: SO_ADMIN},
  VISIT_MANAGE: {key: "visit.manage", label: "Record technical visits", group: G.CADASTROS, scope: "workspace", roles: OPERAM},
  VISIT_MANAGE_ALL: {key: "visit.manage.all", label: "Change technician and date, cancel and edit any technical visit", group: G.CADASTROS, scope: "workspace", roles: GESTOR},
  ISSUE_TYPE_MANAGE: {key: "issue.type.manage", label: "Manage ticket types and properties", group: G.CADASTROS, scope: "workspace", roles: MEMBRO_E_GESTOR},
  IMPORT_MANAGE: {key: "import.manage", label: "Import data", group: G.CADASTROS, scope: "workspace", roles: MEMBRO_E_GESTOR},
  INTEGRATION_MANAGE: {key: "integration.manage", label: "Manage integrations and webhooks", group: G.CADASTROS, scope: "workspace", roles: MEMBRO_E_GESTOR},
  AI_CONFIG: {key: "ai.config", label: "Configure AI providers", group: G.CADASTROS, scope: "workspace", roles: MEMBRO_E_GESTOR},
  PLUGIN_MANAGE: {key: "plugin.manage", label: "Install and remove plugins", group: G.CADASTROS, scope: "workspace", roles: SO_ADMIN},
  PORTAL_MANAGE: {key: "portal.manage", label: "Manage client portal accounts", group: G.CADASTROS, scope: "workspace", roles: SO_ADMIN},
  // W44: cuts the screen made by level that had no action. Default = the previous cut.
  ISSUE_EXPORT: {key: "issue.export", label: "Export tickets", group: G.CADASTROS, scope: "workspace", roles: ["member"]},
  EXTENSION_UPLOAD: {key: "extension.upload", label: "Upload plugins and widgets", group: G.CADASTROS, scope: "workspace", roles: ["ti"]},
  CONTATO_EXPORT: {key: "contato.export", label: "Generate and export the assignee e-mail list", group: G.CADASTROS, scope: "workspace", roles: GESTOR},
  OUVIDORIA_READ: {key: "ouvidoria.read", label: "Read the ombudsman", group: G.OUVIDORIA, scope: "workspace", roles: GESTOR},
  OUVIDORIA_CRIAR_SOLICITACAO: {key: "ouvidoria.criar_solicitacao", label: "Create request from the ombudsman", description: "Creates the request and assigns someone from Support; the ombudsman shows the process.", group: G.OUVIDORIA, scope: "workspace", roles: GESTOR},
  DENUNCIA_READ: {key: "denuncia.read", label: "Read anonymous reports", group: G.OUVIDORIA, scope: "workspace", roles: GESTOR},
  CURRICULO_READ: {key: "curriculo.read", label: "View and manage résumés", group: G.OUVIDORIA, scope: "workspace", roles: GESTOR},
  WIKI_VIEW: {key: "wiki.view", label: "Read the wiki", group: G.WIKI, scope: "workspace", roles: TODOS},
  WIKI_EDIT: {key: "wiki.edit", label: "Write and organize wiki pages", group: G.WIKI, scope: "workspace", roles: ESCREVEM},
  POSATENDIMENTO_RECORD: {key: "posatendimento.record", label: "Record after-service follow-up", group: G.POS_ATENDIMENTO, scope: "workspace", roles: ["atendimento", "qualidade", "gestor_projeto"]},
  POSATENDIMENTO_VERIFY: {key: "posatendimento.verify", label: "Verify after-service follow-up", group: G.POS_ATENDIMENTO, scope: "workspace", roles: ["qualidade", "gestor_projeto"]},
} as const satisfies Record<string, ActionDef>;

type Catalog = typeof ACTION_CATALOG;

/** Name of each action in code (`EProjectAction.ISSUE_VIEW` → `"issue.view"`). */
export const EProjectAction = Object.fromEntries(
  Object.entries(ACTION_CATALOG).map(([nome, def]) => [nome, def.key]),
) as {readonly [K in keyof Catalog]: Catalog[K]["key"]};
export type EProjectAction = Catalog[keyof Catalog]["key"];

export const ALL_ACTIONS: EProjectAction[] = Object.values(ACTION_CATALOG).map((a) => a.key);

const ACTION_KEYS = new Set<string>(ALL_ACTIONS);

export const isKnownAction = (key: unknown): key is EProjectAction => typeof key === "string" && ACTION_KEYS.has(key);

/**
 * Actions whose default distribution already applied before the catalog (the 28 originals,
 * minus `state.manage` and `project.settings`, which now reach the Member).
 * A stored role without `known_actions` is treated as one that already knew these:
 * what the admin removed from it does not come back; the rest enters once.
 */
export const BASELINE_KNOWN_ACTIONS: string[] = [
  "issue.view", "comment.read", "attachment.view", "issue.create", "issue.edit.own", "issue.edit.all",
  "issue.delete.own", "issue.delete.all", "issue.assign.self", "issue.assign.others", "state.unrestricted",
  "comment.create", "comment.edit.own", "comment.delete.own", "comment.delete.all", "attachment.upload",
  "attachment.delete.own", "attachment.delete.all", "intake.create", "intake.review", "cycle.manage",
  "module.manage", "label.manage", "view.create", "page.create", "member.manage",
];

export type DefaultRole = {
  key: SystemRoleKey;
  name: string;
  level: number; // mirrors the legacy `role` Int (EUserPermissions)
  permissions: EProjectAction[];
};

const actionsOfRole = (key: SystemRoleKey): EProjectAction[] =>
  key === "admin"
    ? [...ALL_ACTIONS]
    : Object.values(ACTION_CATALOG)
        .filter((a) => (a.roles as readonly string[]).includes(key))
        .map((a) => a.key);

// 7 system roles. `member` stays at 15 (mirrors EUserPermissions.MEMBER):
// with 10 no role=15 membership matched and the whole workflow was bypassed.
export const DEFAULT_ROLES: DefaultRole[] = (
  [
    ["guest", "Viewer", 5],
    ["atendimento", "Support", 6],
    ["qualidade", "Quality", 8],
    ["member", "Member", 15],
    ["ti", "TI", 12],
    ["gestor_projeto", "Project Manager", 18],
    ["admin", "Administrator", 20],
  ] as const
).map(([key, name, level]) => ({key, name, level, permissions: actionsOfRole(key)}));

const asStringList = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : []);

/**
 * Effective permissions of a person: those of the role, plus what was granted to
 * them, minus what was denied. Denial wins. A key outside the catalog is dropped.
 */
export function applyMemberOverrides(rolePermissions: readonly string[], overrides: {granted: unknown; revoked: unknown}): string[] {
  const negadas = new Set(asStringList(overrides.revoked));
  const somadas = [...rolePermissions, ...asStringList(overrides.granted)].filter(isKnownAction);
  return [...new Set(somadas)].filter((a) => !negadas.has(a));
}

/**
 * Brings NEW catalog actions to an already stored role without undoing what the admin
 * edited: only what the role did not yet know and is in its default gets in.
 */
export function mergeNewActions(
  role: {permissions: unknown; knownActions: unknown},
  defaults: readonly string[],
): {permissions: string[]; knownActions: string[]} {
  const conhecidas = new Set(role.knownActions == null ? BASELINE_KNOWN_ACTIONS : asStringList(role.knownActions));
  const atuais = asStringList(role.permissions);
  const novas = defaults.filter((a) => !conhecidas.has(a) && !atuais.includes(a));
  return {permissions: [...atuais, ...novas], knownActions: [...ALL_ACTIONS]};
}

// Default state names (must match DEFAULT_STATES in scripts/migrate-sac.ts).
export const STATE = {
  TRIAGEM: "Triagem",
  PENDENCIAS: "Pendências",
  A_FAZER: "A Fazer",
  EM_ANALISE: "Em Análise",
  EM_DESENVOLVIMENTO: "Em Desenvolvimento",
  EM_TESTE: "Em Teste",
  CONCLUIDO: "Concluído",
  CANCELADO: "Cancelado",
} as const;

export type TransitionRule = {fromGroup: string; fromStateName?: string | null; toGroup: string; toStateName?: string | null};

// Default transition matrix for non-unrestricted roles. Admin/Manager move freely.
export const DEFAULT_TRANSITIONS: Record<string, TransitionRule[]> = {
  qualidade: [
    {fromGroup: "triage", toGroup: "unstarted", toStateName: STATE.A_FAZER}, // approves intake → A Fazer
    {fromGroup: "unstarted", fromStateName: STATE.A_FAZER, toGroup: "started", toStateName: STATE.EM_ANALISE}, // sends to analysis
    {fromGroup: "started", fromStateName: STATE.EM_ANALISE, toGroup: "started", toStateName: STATE.EM_DESENVOLVIMENTO},
    {fromGroup: "started", fromStateName: STATE.EM_TESTE, toGroup: "started", toStateName: STATE.EM_DESENVOLVIMENTO}, // return
    {fromGroup: "started", fromStateName: STATE.EM_TESTE, toGroup: "completed"}, // completes after testing
    {fromGroup: "triage", toGroup: "cancelled"},
    {fromGroup: "started", toGroup: "cancelled"},
    {fromGroup: "unstarted", toGroup: "cancelled"},
  ],
  ti: [
    {fromGroup: "unstarted", fromStateName: STATE.A_FAZER, toGroup: "started", toStateName: STATE.EM_DESENVOLVIMENTO},
    {fromGroup: "started", fromStateName: STATE.EM_ANALISE, toGroup: "started", toStateName: STATE.EM_DESENVOLVIMENTO},
    // IT can also park work back in "A Fazer" (own to-do lane) from development.
    {fromGroup: "started", fromStateName: STATE.EM_DESENVOLVIMENTO, toGroup: "unstarted", toStateName: STATE.A_FAZER},
    {fromGroup: "started", fromStateName: STATE.EM_DESENVOLVIMENTO, toGroup: "started", toStateName: STATE.EM_TESTE},
    // Completing belongs to Quality: IT hands over in "Em Teste" and stops there. The
    // "Em Teste → completed" line existed here and let IT close its own
    // work, which is exactly what the separation of departments wants to avoid.
    {fromGroup: "started", toGroup: "cancelled"},
    {fromGroup: "unstarted", toGroup: "cancelled"},
  ],
  atendimento: [
    {fromGroup: "triage", toGroup: "triage"}, // only keeps in triage
  ],
  member: [
    {fromGroup: "triage", toGroup: "unstarted"},
    {fromGroup: "backlog", toGroup: "unstarted"},
    {fromGroup: "unstarted", toGroup: "backlog"},
    {fromGroup: "unstarted", toGroup: "started"},
    {fromGroup: "started", toGroup: "started"},
    {fromGroup: "started", toGroup: "completed"},
    {fromGroup: "backlog", toGroup: "started"},
    {fromGroup: "triage", toGroup: "cancelled"},
    {fromGroup: "backlog", toGroup: "cancelled"},
    {fromGroup: "unstarted", toGroup: "cancelled"},
    {fromGroup: "started", toGroup: "cancelled"},
  ],
  // guest: no transitions
};

// ── Runtime helpers (read live config from the DB) ────────────────────────────

export type EffectiveRole = {
  id: string | null;
  key: string;
  level: number;
  permissions: string[];
};

/**
 * Default role matching a legacy level (the highest role whose `level` does not
 * exceed the given one).
 *
 * DEFAULT_ROLES is NOT ordered by level (member=15 appears before ti=12),
 * so scanning the reversed list returned "ti" for a role=15 membership —
 * members were linked to the IT role in the seed and received IT permissions
 * in workspaces not yet seeded. Sorting by descending level avoids depending on
 * declaration order.
 */
export function defaultRoleForLevel(level: number): DefaultRole {
  const byLevelDesc = [...DEFAULT_ROLES].sort((a, b) => b.level - a.level);
  return byLevelDesc.find((d) => level >= d.level) ?? byLevelDesc[byLevelDesc.length - 1];
}

/**
 * What to sync on an already stored system role, at every boot.
 *
 * `level` is structural (resolveRole matches the membership `role` Int by it) and
 * always goes back to the default. Permissions belong to the admin: they only receive the NEW actions of the
 * catalog (`mergeNewActions`), unless RESEED_WORKFLOW=true forces the code
 * default back.
 */
function buildSystemRoleSync(role: {permissions: unknown; knownActions?: unknown}, def: DefaultRole, reseed: boolean) {
  const merged = mergeNewActions({permissions: role.permissions, knownActions: role.knownActions ?? null}, def.permissions);
  return {
    level: def.level,
    permissions: reseed ? def.permissions : merged.permissions,
    knownActions: merged.knownActions,
  };
}

/**
 * Idempotently seed the 7 system roles + default visibility/transition rules for
 * a workspace, then link any members that don't yet have a workflowRole (by
 * mapping their legacy role Int to the closest system role level).
 * Accepts a PrismaClient instance so it works from seed.ts and the migration.
 */
export async function seedWorkflowRoles(db: any, workspaceId: string): Promise<Record<string, string>> {
  const keyToId: Record<string, string> = {};
  const reseed = process.env.RESEED_WORKFLOW === "true";
  for (const def of DEFAULT_ROLES) {
    let role = await db.workflowRole.findFirst({where: {workspaceId, key: def.key, deletedAt: null}});
    if (!role) {
      role = await db.workflowRole.create({
        data: {
          workspaceId,
          key: def.key,
          name: def.name,
          level: def.level,
          isSystem: true,
          permissions: def.permissions,
          knownActions: ALL_ACTIONS,
        },
      });
    } else if (role.isSystem) {
      role = await db.workflowRole.update({where: {id: role.id}, data: buildSystemRoleSync(role, def, reseed)});
    }
    keyToId[def.key] = role.id;
  }

  // By default we only seed transition rows for a role that has none,
  // so admin edits made through the roles API survive restarts. Set
  // RESEED_WORKFLOW=true to force the code defaults back onto the system roles
  // (use after changing DEFAULT_TRANSITIONS).
  for (const [key, rules] of Object.entries(DEFAULT_TRANSITIONS)) {
    const roleId = keyToId[key];
    if (!roleId) continue;
    const count = await db.roleStateTransition.count({where: {roleId}});
    if (count > 0 && !reseed) continue;
    if (count > 0) await db.roleStateTransition.deleteMany({where: {roleId}});
    await db.roleStateTransition.createMany({
      data: rules.map((r) => ({
        roleId,
        workspaceId,
        fromGroup: r.fromGroup,
        fromStateName: r.fromStateName ?? null,
        toGroup: r.toGroup,
        toStateName: r.toStateName ?? null,
        allowed: true,
      })),
    });
  }

  const pickKey = (roleInt: number) => defaultRoleForLevel(roleInt).key;

  for (const table of ["workspaceMember", "projectMember"] as const) {
    const members = await db[table].findMany({where: {workspaceId, deletedAt: null, workflowRoleId: null}});
    for (const m of members) {
      await db[table].update({where: {id: m.id}, data: {workflowRoleId: keyToId[pickKey(m.role)]}});
    }
  }

  return keyToId;
}

export function roleCan(role: EffectiveRole, action: EProjectAction): boolean {
  return role.permissions.includes(action);
}

/**
 * The action applies to the record: the "all" one always applies; the "own" one,
 * only to the author. Pure rule of `requireOwnOrAll`, which the home also uses to
 * know, without throwing, whether the person can touch the ticket.
 */
export function canOwnOrAll(role: EffectiveRole, isOwner: boolean, ownAction: EProjectAction, allAction: EProjectAction): boolean {
  return roleCan(role, allAction) || (isOwner && roleCan(role, ownAction));
}

export type EtapaDaTransicao = {group: string; name: string};

/**
 * Can the role take the ticket from one stage to another? Pure rule of
 * `canTransition` (which only fetches the role stored rules); the board and the home
 * complete checkbox decide by the same rows.
 */
export function isTransitionAllowed(role: EffectiveRole, regras: TransitionRule[], from: EtapaDaTransicao, to: EtapaDaTransicao): boolean {
  if (roleCan(role, EProjectAction.STATE_MOVE_UNRESTRICTED)) return true;
  if (from.name === to.name) return true; // no-op move
  return regras.some(
    (r) =>
      r.fromGroup === from.group &&
      (!r.fromStateName || r.fromStateName === from.name) &&
      r.toGroup === to.group &&
      (!r.toStateName || r.toStateName === to.name),
  );
}

/**
 * Keeps a member's project links consistent with the role they have
 * in the workspace.
 *
 * There are TWO columns, and both matter: `role` (the level) and `workflowRoleId` (the
 * explicit link to the configurable role). The link decides — it
 * has priority in `resolveRole` —, so changing only the level changes nothing in
 * practice. That was the hole: people marked as IT kept pointing to
 * "Project Manager" and so they completed tickets and sent them back to Triage.
 */
export async function syncFuncaoNosProjetos(
  db: {
    workflowRole: {findFirst: (args: any) => Promise<any>};
    projectMember: {updateMany: (args: any) => Promise<any>};
  },
  workspaceId: string,
  memberId: string,
  level: number,
): Promise<void> {
  const funcao = await db.workflowRole.findFirst({where: {workspaceId, level, deletedAt: null}});
  await db.projectMember.updateMany({
    where: {workspaceId, memberId, deletedAt: null},
    data: {role: level, ...(funcao && {workflowRoleId: funcao.id})},
  });
}
