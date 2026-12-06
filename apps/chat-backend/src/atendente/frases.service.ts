/**
 * Ready-made phrases: the space ones (registered by whoever administers the chat) and
 * personal ones (each agent looks after their own). Rules in `frases.ts`; here only the
 * orchestration with the database.
 *
 * Every read and write goes through the OWNER: a space phrase has a null `ownerUserId`,
 * a personal one has the id of whoever registered it. A phrase from another owner answers 404,
 * as if it did not exist.
 */

import prisma from "@db";
import { FraseNaoEncontradaError, requireValid } from "@/atendente/errors";
import {
  ESCOPO_DA_FRASE,
  FRASES_PADRAO,
  buildDonoDaFrase,
  buildFiltroDasFrasesVisiveis,
  parseFrase,
  readEscopoDaFrase,
  type EscopoDaFrase,
} from "@/atendente/frases";
import { asCorpo } from "@/ligacoes/payload";

type Frase = { id: string; texto: string; ordem: number; ownerUserId: string | null };

/** Who acts and on which phrases: the space (null owner) or their own. */
export type DonoDaFrase = { slug: string; escopo: EscopoDaFrase; userId: string };

const ORDEM = [{ ordem: "asc" as const }, { createdAt: "asc" as const }];

const serializeFrase = (f: Frase) => ({ id: f.id, texto: f.texto, ordem: f.ordem, escopo: readEscopoDaFrase(f) });

const buildFiltroDoDono = ({ slug, escopo, userId }: DonoDaFrase) => ({
  workspaceId: slug,
  ownerUserId: buildDonoDaFrase(escopo, userId),
});

const listWhere = async (where: object) => ({
  results: (await prisma.chatFrasePronta.findMany({ where, orderBy: ORDEM })).map(serializeFrase),
});

/** The composer of whoever serves: space and personal ones. */
export const listFrasesVisiveis = (slug: string, userId: string) =>
  listWhere(buildFiltroDasFrasesVisiveis(slug, userId));

/** Only the owner's (the space configuration lists only the shared ones). */
export const listFrasesDoDono = (dono: DonoDaFrase) => listWhere(buildFiltroDoDono(dono));

export async function createFrase(dono: DonoDaFrase, body: unknown) {
  const dados = requireValid(parseFrase(body));
  return serializeFrase(await prisma.chatFrasePronta.create({ data: { ...buildFiltroDoDono(dono), ...dados } }));
}

async function requireFrase(dono: DonoDaFrase, id: string) {
  const frase = await prisma.chatFrasePronta.findFirst({ where: { id, ...buildFiltroDoDono(dono) } });
  if (!frase) throw new FraseNaoEncontradaError();
  return frase;
}

/** PATCH: what did not come stays as it was. */
export async function updateFrase(dono: DonoDaFrase, id: string, body: unknown) {
  const atual = await requireFrase(dono, id);
  const dados = requireValid(parseFrase({ texto: atual.texto, ordem: atual.ordem, ...asCorpo(body) }));
  return serializeFrase(await prisma.chatFrasePronta.update({ where: { id }, data: dados }));
}

export async function deleteFrase(dono: DonoDaFrase, id: string) {
  await requireFrase(dono, id);
  await prisma.chatFrasePronta.delete({ where: { id } });
  return { ok: true };
}

/**
 * The SAC phrases, only when the space does not yet have any shared phrase
 * (clicking again does not duplicate; a personal phrase does not count).
 */
export async function seedFrasesPadrao(slug: string, userId: string) {
  const doEspaco: DonoDaFrase = { slug, escopo: ESCOPO_DA_FRASE.ESPACO, userId };
  const { workspaceId, ownerUserId } = buildFiltroDoDono(doEspaco);
  const existentes = await prisma.chatFrasePronta.count({ where: { workspaceId, ownerUserId } });
  if (!existentes)
    await prisma.chatFrasePronta.createMany({
      data: FRASES_PADRAO.map((texto, ordem) => ({ workspaceId, ownerUserId, texto, ordem })),
    });
  return listFrasesDoDono(doEspaco);
}
