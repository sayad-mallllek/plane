/**
 * Chat permissions via the Plane action matrix (permissions v2).
 *
 * The chat module registers its own actions in the api-ts catalog
 * (`apps/api-ts/src/utils/acoes-do-chat.ts`), and the Roles screen lets the admin
 * choose which roles get each one. Here they are read from the shared
 * database (saved role + per-person exceptions):
 *
 *  - `chat.atender`          connects, appears in lists, takes over and replies.
 *  - `chat.pausar`           pauses and resumes the conversation and the no-reply alert.
 *  - `chat.encerrar`         closes the conversation (REST and WS).
 *  - `chat.abrir_chamado`    links the ticket opened from the conversation.
 *  - `chat.transferir`       hands the conversation over to another agent.
 *  - `chat.ver_todas`        sees other people's conversations (list, manager, calls).
 *  - `chat.ver_fila`         sees the queue and the bot in the list.
 *  - `chat.relatorios`       panel, monitor, ratings per agent, due dates and calls.
 *  - `chat.ver_avaliacao`    client rating and comment on the conversation (list, history, transcript).
 *  - `chat.disparo`          sends bulk messages (src/disparo/).
 *  - `chat.configurar`       queue, bot, schedules, agents and telephony.
 *  - `chat.frases_do_espaco` edits the shared canned phrases.
 *
 * The chat container does not carry the api-ts code, so the keys and the
 * exception rule are repeated here; `tests/permissoes-do-chat.test.ts`
 * compares the two and breaks if they diverge. The per-role defaults are saved
 * by api-ts at boot. Without a saved role, the chat denies.
 */

import prisma from "@db";

export const CHAT_ACTION = {
  ATENDER: "chat.atender",
  PAUSAR: "chat.pausar",
  ENCERRAR: "chat.encerrar",
  ABRIR_CHAMADO: "chat.abrir_chamado",
  TRANSFERIR: "chat.transferir",
  VER_TODAS: "chat.ver_todas",
  VER_FILA: "chat.ver_fila",
  RELATORIOS: "chat.relatorios",
  VER_AVALIACAO: "chat.ver_avaliacao",
  DISPARO: "chat.disparo",
  CONFIGURAR: "chat.configurar",
  FRASES_DO_ESPACO: "chat.frases_do_espaco",
} as const;
export type ChatAction = (typeof CHAT_ACTION)[keyof typeof CHAT_ACTION];

const CHAT_ACTIONS = new Set<string>(Object.values(CHAT_ACTION));

const parseList = (raw: unknown): string[] => {
  const valor = typeof raw === "string" ? safeJson(raw) : raw;
  return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === "string") : [];
};

function safeJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

/** Same rule as api-ts (`applyMemberOverrides`), restricted to the chat actions. */
export function applyChatOverrides(
  base: readonly string[],
  overrides: { granted: unknown; revoked: unknown }
): string[] {
  const negadas = new Set(parseList(overrides.revoked));
  const somadas = [...base, ...parseList(overrides.granted)].filter((a) => CHAT_ACTIONS.has(a));
  return [...new Set(somadas)].filter((a) => !negadas.has(a));
}

type LinhaDePermissao = { permissions: unknown; granted: unknown; revoked: unknown };

/** Effective chat actions of a membership. Without a saved role (`null`), none. */
export function resolveChatActions(linha: LinhaDePermissao): string[] {
  if (linha.permissions == null) return [];
  return applyChatOverrides(parseList(linha.permissions), { granted: linha.granted, revoked: linha.revoked });
}

type LinhaDoMembro = LinhaDePermissao & { id: string; name: string };

/**
 * Active workspace members with each one's effective role: the linked one
 * (`workflow_role_id`) or, without a link, the one of the same level, like `resolveRole`
 * in api-ts. `slug` is the Plane workspace slug (the chat `workspaceId`).
 */
async function readMembros(slug: string, userId?: string): Promise<LinhaDoMembro[]> {
  const filtroUsuario = userId ?? null;
  return (await prisma.$queryRaw`
    SELECT u.id::text AS id,
           COALESCE(NULLIF(u.display_name, ''), NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.email) AS name,
           COALESCE(vinculada.permissions, por_nivel.permissions) AS permissions,
           wm.granted_actions AS granted,
           wm.revoked_actions AS revoked
    FROM workspace_members wm
    JOIN workspaces w ON w.id = wm.workspace_id
    JOIN users u ON u.id = wm.member_id
    LEFT JOIN workflow_roles vinculada
      ON vinculada.id = wm.workflow_role_id AND vinculada.deleted_at IS NULL
    LEFT JOIN LATERAL (
      SELECT r.permissions FROM workflow_roles r
      WHERE r.workspace_id = wm.workspace_id AND r.level = wm.role AND r.deleted_at IS NULL
      ORDER BY r.is_system DESC LIMIT 1
    ) por_nivel ON true
    WHERE w.slug = ${slug} AND wm.deleted_at IS NULL AND wm.is_active = true
      AND (${filtroUsuario}::text IS NULL OR wm.member_id::text = ${filtroUsuario}::text)
    ORDER BY name ASC`) as LinhaDoMembro[];
}

/** Does the person have the chat action in this workspace? Database down = no. */
export async function hasChatAction(slug: string, userId: string, action: ChatAction): Promise<boolean> {
  try {
    const [linha] = await readMembros(slug, userId);
    return !!linha && resolveChatActions(linha).includes(action);
  } catch (e) {
    console.error("[permissoes] hasChatAction", e);
    return false;
  }
}

export type Atendente = { id: string; name: string };

/**
 * Everyone in the workspace who serves (`chat.atender`), in alphabetical order. Single
 * source of the agent lists (transfer, queue). Database down
 * returns an empty list: a screen with no options, not a screen with the wrong team.
 */
export async function listAtendentes(slug: string): Promise<Atendente[]> {
  try {
    const membros = await readMembros(slug);
    return membros
      .filter((m) => resolveChatActions(m).includes(CHAT_ACTION.ATENDER))
      .map(({ id, name }) => ({ id, name }));
  } catch (e) {
    console.error("[permissoes] listAtendentes", e);
    return [];
  }
}
