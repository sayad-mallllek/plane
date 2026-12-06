/**
 * Ready-made agent phrases, inserted in the composer: the space ones
 * (shared, configured by whoever administers) and each agent's personal
 * ones. The SAC had ten fixed phrases in `popChatAtendimento.php`; the first
 * seven became the default offered in the configuration. The last three were the
 * satisfaction survey typed by hand, which the chat already does by itself
 * (`src/rating.ts`), so they were left out.
 *
 * Pure: only validates what arrives.
 */

import { asCorpo, erro, finish, readText, type CampoComErro, type Resultado } from "@/ligacoes/payload";

export const FRASES_PADRAO: readonly string[] = [
  "Thank you for your visit and we are at your disposal to assist you. Please do not hesitate to call us and come back anytime.",
  "I will submit a correction request and get back to you when it is ready.",
  "Please wait a moment.",
  "Is there anything I can help with?",
  "Is there anything else I can help with?",
  "One moment please, I will check your request.",
  "I will pull up your database to check the error.",
];

const LIMITE_DO_TEXTO = 1000;

export type DadosDaFrase = { texto: string; ordem: number };

const readOrdem = (valor: unknown): number => {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= 0 ? numero : 0;
};

/**
 * Space phrase: shared, registered by whoever administers the chat.
 * Phrase for personal use: only who registered it sees, edits and deletes it.
 */
export const ESCOPO_DA_FRASE = { ESPACO: "espaco", PESSOAL: "pessoal" } as const;
export type EscopoDaFrase = (typeof ESCOPO_DA_FRASE)[keyof typeof ESCOPO_DA_FRASE];

const DONO_POR_ESCOPO: Record<EscopoDaFrase, (userId: string) => string | null> = {
  [ESCOPO_DA_FRASE.ESPACO]: () => null,
  [ESCOPO_DA_FRASE.PESSOAL]: (userId) => userId,
};

/** The saved `owner_user_id`: null is the space's. */
export const buildDonoDaFrase = (escopo: EscopoDaFrase, userId: string): string | null =>
  DONO_POR_ESCOPO[escopo](userId);

export const readEscopoDaFrase = (frase: { ownerUserId: string | null }): EscopoDaFrase =>
  frase.ownerUserId ? ESCOPO_DA_FRASE.PESSOAL : ESCOPO_DA_FRASE.ESPACO;

/** What shows in the composer of whoever serves: space and personal ones. */
export const buildFiltroDasFrasesVisiveis = (slug: string, userId: string) => ({
  workspaceId: slug,
  OR: [{ ownerUserId: null }, { ownerUserId: userId }],
});

export function parseFrase(body: unknown): Resultado<DadosDaFrase> {
  const corpo = asCorpo(body);
  const texto = readText(corpo.texto, Number.MAX_SAFE_INTEGER);
  const errors: CampoComErro[] = [];
  if (!texto) errors.push(erro("texto", "Enter the phrase text."));
  if (texto && texto.length > LIMITE_DO_TEXTO)
    errors.push(erro("texto", `The phrase can have at most ${LIMITE_DO_TEXTO} characters.`));
  return finish(errors, () => ({ texto: texto!, ordem: readOrdem(corpo.ordem) }));
}
