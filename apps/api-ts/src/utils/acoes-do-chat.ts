// Service module (chat) actions in the permission matrix.
//
// The chat registers its own actions HERE, and `ACTION_CATALOG` incorporates them: the
// Roles screen shows one checkbox per action, and the admin chooses which roles
// transfer, close, see the queue etc. The chat-backend (another container, without
// this code) repeats the keys in `apps/chat-backend/src/permissoes.ts`; the test
// `tests/permissoes-do-chat.test.ts` there fails if the lists diverge.
//
// `chat.gerenciar` and `chat.administrar` were the coarse actions from before. The
// migration `20261009120000_acoes_finas_do_chat` converted what was stored:
// whoever served got pause, close and open ticket; whoever managed got
// transfer, reports and see all; whoever administered got all.
//
// `chat.ver_avaliacao` (W42) separated the customer's rating from `chat.configurar`:
// sometimes the agent should not see the rating they received, so as not to take it out
// on the customer in the next service. The migration
// `20261009140000_ver_avaliacao_do_chat` gave it to whoever had `chat.configurar`.
//
// The defaults reproduce the previous cut, so nothing changes silently.
// Only TYPE matters: the catalog imports this file, and the chat-backend imports the
// catalog in tests (the `@utils` alias there points here).

import type { ActionDef } from "@utils/permissions";

export const GRUPO_DO_CHAT = "Service (chat)";

const QUEM_ATENDE = ["atendimento", "qualidade", "ti", "member", "gestor_projeto"] as const;
const MEMBRO_E_GESTOR = ["member", "gestor_projeto"] as const;
const GESTOR = ["gestor_projeto"] as const;
const SO_ADMIN = [] as const;

const G = GRUPO_DO_CHAT;

// One item per action, in the order the Roles screen draws them.
export const ACOES_DO_CHAT = {
  CHAT_ATENDER: {
    key: "chat.atender",
    label: "Serve in chat",
    description: "Connect to service, take over conversations and reply.",
    group: G,
    scope: "workspace",
    roles: QUEM_ATENDE,
  },
  CHAT_PAUSAR: {
    key: "chat.pausar",
    label: "Pause conversations",
    description: "Pause and resume the conversation and the unanswered-customer alert.",
    group: G,
    scope: "workspace",
    roles: QUEM_ATENDE,
  },
  CHAT_ENCERRAR: {
    key: "chat.encerrar",
    label: "Close conversations",
    description: "Close the conversation with the service classification.",
    group: G,
    scope: "workspace",
    roles: QUEM_ATENDE,
  },
  CHAT_ABRIR_CHAMADO: {
    key: "chat.abrir_chamado",
    label: "Open ticket from conversation",
    description: "Create the ticket with the conversation and attached files.",
    group: G,
    scope: "workspace",
    roles: QUEM_ATENDE,
  },
  CHAT_TRANSFERIR: {
    key: "chat.transferir",
    label: "Transfer conversations",
    description: "Hand the conversation to another agent.",
    group: G,
    scope: "workspace",
    roles: MEMBRO_E_GESTOR,
  },
  CHAT_VER_TODAS: {
    key: "chat.ver_todas",
    label: "View other agents' conversations",
    description: "Includes closed ones, the conversation manager and the others' calls.",
    group: G,
    scope: "workspace",
    roles: MEMBRO_E_GESTOR,
  },
  CHAT_VER_FILA: {
    key: "chat.ver_fila",
    label: "View the queue and the bot",
    description: "Shows the conversations waiting for an agent or with the bot.",
    group: G,
    scope: "workspace",
    roles: SO_ADMIN,
  },
  CHAT_RELATORIOS: {
    key: "chat.relatorios",
    label: "View chat reports",
    description: "Panel, live monitor, ratings per agent, due dates and calls.",
    group: G,
    scope: "workspace",
    roles: MEMBRO_E_GESTOR,
  },
  CHAT_VER_AVALIACAO: {
    key: "chat.ver_avaliacao",
    label: "View the customer rating",
    description: "Score and comment the customer gave the service, in the conversation and in the history.",
    group: G,
    scope: "workspace",
    roles: SO_ADMIN,
  },
  CHAT_DISPARO: {
    key: "chat.disparo",
    label: "Send bulk messages",
    description: "Send the same message to a list of contacts.",
    group: G,
    scope: "workspace",
    roles: GESTOR,
  },
  CHAT_CONFIGURAR: {
    key: "chat.configurar",
    label: "Configure the chat",
    description: "Queue, bot, schedules, agents, WhatsApp and telephony.",
    group: G,
    scope: "workspace",
    roles: SO_ADMIN,
  },
  CHAT_FRASES_DO_ESPACO: {
    key: "chat.frases_do_espaco",
    label: "Edit the workspace canned phrases",
    description: "Create, edit and delete the phrases all agents use.",
    group: G,
    scope: "workspace",
    roles: SO_ADMIN,
  },
} as const satisfies Record<string, ActionDef & { description: string }>;
