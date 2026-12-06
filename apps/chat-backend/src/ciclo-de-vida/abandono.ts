/**
 * How the conversation ended and, when the customer left it, which of the five SAC
 * abandonment types (`sac_chat_regrasupdate.php`) it is.
 *
 * The numbers are the legacy ones, on purpose: the old and new reports
 * talk about the same "type 3". Pure rules only, no database.
 */

export const TIPO_ABANDONO = {
  DURANTE_A_CONVERSA: 1,
  ANTES_DE_INICIAR: 2,
  NA_FILA: 3,
  NAO_VOLTOU_DA_PAUSA: 4,
  INATIVIDADE: 5,
} as const;
export type TipoAbandono = (typeof TIPO_ABANDONO)[keyof typeof TIPO_ABANDONO];

const ROTULO: Record<TipoAbandono, string> = {
  1: "During the conversation",
  2: "Before starting",
  3: "In the waiting queue",
  4: "Did not return from pause",
  5: "Inactivity",
};

export const rotuloDoAbandono = (tipo: number | null | undefined): string =>
  ROTULO[tipo as TipoAbandono] ?? "Not reported";

/** What caused the end. Becomes `chat_sessions.end_kind`. */
export const CAUSA_DO_FIM = {
  ATENDENTE: "atendente",
  CLIENTE_ENCERROU: "cliente",
  CLIENTE_SAIU: "cliente_saiu",
  INATIVIDADE: "inatividade",
  PAUSA_VENCIDA: "pausa_vencida",
  FIM_DO_DIA: "fim_do_dia",
  ROBO: "robo",
  /** The ticket opened from the conversation was completed or cancelled. */
  CHAMADO: "chamado",
} as const;
export type CausaDoFim = (typeof CAUSA_DO_FIM)[keyof typeof CAUSA_DO_FIM];

export type SituacaoNoFim = { status: string; hasAttendantMessage: boolean };

type Classificador = (situacao: SituacaoNoFim) => TipoAbandono | null;

const AINDA_SEM_ATENDENTE = new Set(["bot", "queued"]);

/** Customer who left (closed the chat or went silent). */
const classifySaida =
  (emConversa: TipoAbandono): Classificador =>
  (situacao) => {
    if (AINDA_SEM_ATENDENTE.has(situacao.status)) return TIPO_ABANDONO.NA_FILA;
    if (!situacao.hasAttendantMessage) return TIPO_ABANDONO.ANTES_DE_INICIAR;
    return emConversa;
  };

const NAO_E_ABANDONO: Classificador = () => null;

const CLASSIFICADOR_POR_CAUSA: Record<CausaDoFim, Classificador> = {
  atendente: NAO_E_ABANDONO,
  cliente: NAO_E_ABANDONO,
  fim_do_dia: NAO_E_ABANDONO,
  robo: NAO_E_ABANDONO,
  chamado: NAO_E_ABANDONO,
  cliente_saiu: classifySaida(TIPO_ABANDONO.DURANTE_A_CONVERSA),
  inatividade: classifySaida(TIPO_ABANDONO.INATIVIDADE),
  pausa_vencida: () => TIPO_ABANDONO.NAO_VOLTOU_DA_PAUSA,
};

export const classifyAbandono = (causa: CausaDoFim, situacao: SituacaoNoFim): TipoAbandono | null =>
  CLASSIFICADOR_POR_CAUSA[causa](situacao);

/** `end_kind` "abandono" is the SAC history, which did not carry the type. */
export const isAbandonado = (s: { abandonType?: number | null; endKind?: string | null }): boolean =>
  s.abandonType != null || s.endKind === "abandono";
