/**
 * The entity the ticket shows. The shared list (`useEntities`) only brings
 * the ACTIVE ones; the ticket's own may be inactive, and then the one that came with it applies.
 * Fetching the list again until the inactive one was found left the screen in an infinite loop
 * of requests (23/11/2026).
 */
type EntidadeComId = { id: string };

type ChamadoComEntidade<E> = { entity_id?: string | null; entity?: E | null };

export const readEntidadeDoChamado = <E extends EntidadeComId>(
  entidades: E[] | undefined,
  chamado: ChamadoComEntidade<E>
): E | null => {
  if (!chamado.entity_id) return null;
  return entidades?.find((entidade) => entidade.id === chamado.entity_id) ?? chamado.entity ?? null;
};
