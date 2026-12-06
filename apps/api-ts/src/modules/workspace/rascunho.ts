/**
 * Body of the workspace draft. The ticket form sends
 * snake_case (`state_id`, `start_date`); the route only read `state` and dropped the
 * stage and dates chosen on the screen.
 */
import { inicioRecebido, vencimentoRecebido } from "@utils/prazo";

type DraftData = Record<string, unknown>;

/** Body field → Prisma column. An empty stage becomes null, never an invalid uuid. */
const CAMPOS_DO_RASCUNHO: Record<string, (valor: any) => DraftData> = {
  name: (valor) => ({ name: valor }),
  priority: (valor) => ({ priority: valor }),
  project_id: (valor) => ({ projectId: valor }),
  state: (valor) => ({ stateId: valor || null }),
  state_id: (valor) => ({ stateId: valor || null }),
  description_html: (valor) => ({ descriptionHtml: valor }),
  start_date: (valor) => ({ startDate: inicioRecebido(valor) }),
  target_date: (valor) => ({ targetDate: vencimentoRecebido(valor) }),
};

export function buildDraftData(corpo: Record<string, unknown>): DraftData {
  const enviados = Object.entries(CAMPOS_DO_RASCUNHO).filter(([campo]) => corpo[campo] !== undefined);
  return Object.assign({}, ...enviados.map(([campo, traduzir]) => traduzir(corpo[campo])));
}
