import prisma from "@db";

/**
 * Sidebar preferences, per person and per workspace: which items stay
 * pinned and in what order. Any key from the web catalog is accepted; the rule of
 * which item appears lives in the web, here only the choice is stored.
 */
export type PreferenciaDaBarra = { key: string; is_pinned?: boolean; sort_order?: number };
export type PreferenciasDaBarra = Record<string, PreferenciaDaBarra>;
export type PreferenciaRecebida = { key: string; is_pinned?: unknown; sort_order?: unknown };

const buildChaveDoAjuste = (userId: string) => `sidebar_prefs:${userId}`;

/** A field that did not come (or came with the wrong type) keeps what was already stored. */
export const mergePreferenciaDaBarra = (
  atual: PreferenciaDaBarra | undefined,
  recebida: PreferenciaRecebida
): PreferenciaDaBarra => ({
  ...atual,
  key: recebida.key,
  ...(typeof recebida.is_pinned === "boolean" ? { is_pinned: recebida.is_pinned } : {}),
  ...(typeof recebida.sort_order === "number" ? { sort_order: recebida.sort_order } : {}),
});

export const isPreferenciaRecebida = (valor: unknown): valor is PreferenciaRecebida =>
  typeof (valor as PreferenciaRecebida | null)?.key === "string" && (valor as PreferenciaRecebida).key !== "";

export const readPreferenciasDaBarra = async (workspaceId: string, userId: string): Promise<PreferenciasDaBarra> => {
  const ajuste = await prisma.workspaceSetting.findFirst({ where: { workspaceId, key: buildChaveDoAjuste(userId) } });
  return (ajuste?.value as PreferenciasDaBarra | null) ?? {};
};

/**
 * Writes the received preferences over the stored ones and returns the whole map.
 * Two clicks in a row on the More menu arrive at the same time: the lock per person and
 * workspace prevents the second write from reading the old map and erasing the first.
 */
export const applyPreferenciasDaBarra = async (
  workspaceId: string,
  userId: string,
  recebidas: PreferenciaRecebida[]
): Promise<PreferenciasDaBarra> => {
  const key = buildChaveDoAjuste(userId);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`${workspaceId}:${key}`}))) AS trava`;
    const ajuste = await tx.workspaceSetting.findFirst({ where: { workspaceId, key } });
    const mapa: PreferenciasDaBarra = { ...(ajuste?.value as PreferenciasDaBarra | null) };
    for (const recebida of recebidas) mapa[recebida.key] = mergePreferenciaDaBarra(mapa[recebida.key], recebida);
    await tx.workspaceSetting.upsert({
      where: { workspaceId_key: { workspaceId, key } },
      create: { workspaceId, key, value: mapa },
      update: { value: mapa },
    });
    return mapa;
  });
};
