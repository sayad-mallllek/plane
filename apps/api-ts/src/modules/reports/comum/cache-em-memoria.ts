/**
 * In-memory cache with expiry, for an expensive report that the screen asks for again
 * right after (the listing and then each page of a user).
 *
 * The per-user breakdown recalculates the milestones of ALL tickets matching the filter
 * (46 thousand in production). Without a cache, each page of a user would pay the whole
 * bill again. It stores the PROMISE, so two simultaneous requests with
 * the same filter share a single computation.
 *
 * Not a distributed cache: each API process has its own, and the data vanishes on
 * restart. That is why expiry is short; the report accepts a few seconds of
 * staleness, and the screen's Refresh button always ends up in a new window.
 */

export type CacheEmMemoria<T> = (chave: string, calcular: () => Promise<T>) => Promise<T>;

type Entrada<T> = { expiraEm: number; valor: Promise<T> };

export function createCacheEmMemoria<T>(ttlMs: number, maxEntradas = 8): CacheEmMemoria<T> {
  const entradas = new Map<string, Entrada<T>>();

  return (chave, calcular) => {
    const agora = Date.now();
    for (const [k, e] of entradas) if (e.expiraEm <= agora) entradas.delete(k);

    const viva = entradas.get(chave);
    if (viva) return viva.valor;

    const valor = calcular();
    valor.catch(() => entradas.delete(chave));
    entradas.set(chave, { expiraEm: agora + ttlMs, valor });

    // Map iterates in insertion order: the first key is the oldest.
    while (entradas.size > maxEntradas) entradas.delete(entradas.keys().next().value!);
    return valor;
  };
}
