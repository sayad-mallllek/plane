/**
 * Code tables for the after-service follow-up. The numbers are those of the legacy service desk
 * (`posatendimento_tipo`, `_solucao`, `_satisfacao`) and go to the database as-is:
 * imported history and new records are read with the same table.
 */

/** `posatendimento_tipo`. MSN only exists in the history. */
export const MEIO_CONTATO = {
  TELEFONE: 1,
  EMAIL: 2,
  MSN: 3,
  CHAT: 4,
  REMOTO: 5,
  COMUNICADOR_INTERNO: 6,
} as const;
export type MeioContato = (typeof MEIO_CONTATO)[keyof typeof MEIO_CONTATO];

/** `posatendimento_solucao`: "did this ticket meet the customer's expectations?" */
export const EXPECTATIVA = { SIM: 4, PARCIALMENTE: 3, NAO: 2, NAO_ERA_O_QUE_PRECISAVA: 1 } as const;
export type Expectativa = (typeof EXPECTATIVA)[keyof typeof EXPECTATIVA];

/** `posatendimento_satisfacao`: "how does the customer rate this service?" */
export const CLASSIFICACAO = { OTIMO: 3, BOM: 2, RUIM: 1 } as const;
export type Classificacao = (typeof CLASSIFICACAO)[keyof typeof CLASSIFICACAO];

/** New field (does not exist in the legacy system), visit only. */
export const PROBLEMA_RESOLVIDO = { SIM: "sim", PARCIAL: "parcial", NAO: "nao" } as const;
export type ProblemaResolvido = (typeof PROBLEMA_RESOLVIDO)[keyof typeof PROBLEMA_RESOLVIDO];

export const POS_ORIGEM = { CHAMADO: "issue", VISITA: "visit" } as const;
export type PosOrigem = (typeof POS_ORIGEM)[keyof typeof POS_ORIGEM];

/** The three statuses of the legacy queue (`sac_posAtendimento.php`). */
export const POS_SITUACAO = {
  PENDENTE_POS: "pending",
  PENDENTE_VERIFICACAO: "to_verify",
  VERIFICADO: "verified",
} as const;
export type PosSituacao = (typeof POS_SITUACAO)[keyof typeof POS_SITUACAO];

export const MEIO_CONTATO_LABELS: Record<MeioContato, string> = {
  1: "Phone",
  2: "E-mail",
  3: "MSN",
  4: "Chat",
  5: "Remote",
  6: "Internal messenger",
};

export const EXPECTATIVA_LABELS: Record<Expectativa, string> = {
  4: "Yes",
  3: "Partially",
  2: "No",
  1: "Not what was needed",
};

export const CLASSIFICACAO_LABELS: Record<Classificacao, string> = { 3: "Great", 2: "Good", 1: "Poor" };

export const PROBLEMA_RESOLVIDO_LABELS: Record<ProblemaResolvido, string> = {
  sim: "Yes",
  parcial: "Partially",
  nao: "No",
};

export const POS_SITUACAO_LABELS: Record<PosSituacao, string> = {
  pending: "Pending after-service follow-up",
  to_verify: "Pending verification",
  verified: "Verified",
};

export const SEM_RESPOSTA = "Not provided";

/** A value coming from outside only has the type after passing through here. */
export const isCodigoDe = <T extends Record<string, string | number>>(tabela: T, valor: unknown): valor is T[keyof T] =>
  Object.values(tabela).includes(valor as string | number);

const labelOf =
  <K extends string | number>(labels: Record<K, string>) =>
  (codigo: unknown): string =>
    labels[codigo as K] ?? SEM_RESPOSTA;

export const getMeioContatoLabel = labelOf(MEIO_CONTATO_LABELS);
export const getExpectativaLabel = labelOf(EXPECTATIVA_LABELS);
export const getClassificacaoLabel = labelOf(CLASSIFICACAO_LABELS);
export const getProblemaResolvidoLabel = labelOf(PROBLEMA_RESOLVIDO_LABELS);
