/**
 * What the service shows each person, by the chat actions in the matrix
 * (`useMyWorkspaceActions(slug).can`). They are the same keys the chat module
 * registers in the api-ts catalog (`apps/api-ts/src/utils/acoes-do-chat.ts`) and
 * that the chat-backend checks on every route. The screen only hides; whoever blocks is the
 * server.
 */

export const ACAO_DO_CHAT = {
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

type Can = (acao: string) => boolean;

export function buildPermissoesDoAtendimento(can: Can) {
  return {
    canTransferir: can(ACAO_DO_CHAT.TRANSFERIR),
    canPausar: can(ACAO_DO_CHAT.PAUSAR),
    canEncerrar: can(ACAO_DO_CHAT.ENCERRAR),
    canAbrirChamado: can(ACAO_DO_CHAT.ABRIR_CHAMADO),
    // Conversation manager, original of a deleted message and edited versions.
    canVerTodas: can(ACAO_DO_CHAT.VER_TODAS),
    // "Queued" and "Bot" tabs of the list.
    canVerFila: can(ACAO_DO_CHAT.VER_FILA),
    // Service panel (reports, monitor, ratings, due times, calls).
    canVerRelatorios: can(ACAO_DO_CHAT.RELATORIOS),
    // "Rating" block of the conversation. Own action: sometimes the agent should not
    // see the score they received, so it does not count against the customer later.
    canVerAvaliacao: can(ACAO_DO_CHAT.VER_AVALIACAO),
    hasConfiguracao: can(ACAO_DO_CHAT.CONFIGURAR) || can(ACAO_DO_CHAT.FRASES_DO_ESPACO),
  };
}

export type PermissoesDoAtendimento = ReturnType<typeof buildPermissoesDoAtendimento>;

/** Tabs of the chat settings, in screen order, with the action each one asks for. */
export const ABAS_DA_CONFIGURACAO = [
  { key: "messages", label: "Messages", acao: ACAO_DO_CHAT.CONFIGURAR },
  { key: "menu", label: "Menu", acao: ACAO_DO_CHAT.CONFIGURAR },
  { key: "queues", label: "Queues", acao: ACAO_DO_CHAT.CONFIGURAR },
  { key: "flows", label: "Flows", acao: ACAO_DO_CHAT.CONFIGURAR },
  { key: "schedules", label: "Hours", acao: ACAO_DO_CHAT.CONFIGURAR },
  { key: "encerramento", label: "Closing", acao: ACAO_DO_CHAT.CONFIGURAR },
  { key: "frases", label: "Phrases", acao: ACAO_DO_CHAT.FRASES_DO_ESPACO },
  { key: "attendants", label: "Agents", acao: ACAO_DO_CHAT.CONFIGURAR },
  { key: "provider", label: "WhatsApp (Z-API)", acao: ACAO_DO_CHAT.CONFIGURAR },
  { key: "telefonia", label: "Telefonia", acao: ACAO_DO_CHAT.CONFIGURAR },
] as const;

export type AbaDaConfiguracao = (typeof ABAS_DA_CONFIGURACAO)[number]["key"];

export const buildAbasDaConfiguracao = (can: Can) => ABAS_DA_CONFIGURACAO.filter((aba) => can(aba.acao));
