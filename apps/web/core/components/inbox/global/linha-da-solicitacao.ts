import { formatNumeroNoSistema } from "@/helpers/numero-no-sistema.helper";

/**
 * What each row of the global requests list shows: the number (the annual one,
 * which the customer receives, and the system's), the entity, and where the request is
 * (stage and department). Before, only the system code and the title came.
 */

type ItemDaLista = {
  project: { identifier: string; name?: string | null } | null;
  issue: { sequence_id: number; ticket_number?: string | null; state_name?: string | null } | null;
  entity: { name: string } | null;
  setor: string | null;
};

export type LinhaDaSolicitacao = {
  numero: string | null;
  noSistema: string | null;
  entidade: string | null;
  ondeEsta: string | null;
};

export const buildLinhaDaSolicitacao = (item: ItemDaLista): LinhaDaSolicitacao => ({
  numero: item.issue?.ticket_number ?? null,
  noSistema: formatNumeroNoSistema(item.project, item.issue?.sequence_id),
  entidade: item.entity?.name ?? null,
  ondeEsta: [item.issue?.state_name, item.setor].filter(Boolean).join(" · ") || null,
});
