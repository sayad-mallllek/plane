/**
 * Reading the technical visits of the customer's entity, for the portal.
 *
 * Read-only, and only for the entity stored on the portal account: an account without an entity
 * sees no visits. The query and the serializer are those of the
 * `technical-visit` module; the cut of what goes out lives in `./visitas`.
 */

import type { ContaDoPortal } from "@modules/portal/conta";
import { isUuid } from "@modules/portal/conta";
import {
  buildVisitaDoCliente,
  buildWhereDasVisitasDoCliente,
  readSituacaoDeVisita,
  type VisitaDoCliente,
} from "@modules/portal/visitas";
import { serializeVisit } from "@modules/technical-visit/visit-serializer";
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";
import { findDetalhesDaVisita, findVisita, listVisitas } from "@modules/technical-visit/visit.dao";

/** The portal does not paginate: 100 visits per status cover years of an entity. */
const LIMITE_DA_LISTA = 100;

export async function findVisitasDaConta(conta: ContaDoPortal, situacao: unknown): Promise<VisitaDoCliente[]> {
  if (!conta.entityId) return [];
  const agora = new Date();
  const where = buildWhereDasVisitasDoCliente(conta.workspaceId, conta.entityId, readSituacaoDeVisita(situacao), agora);
  const visitas = await listVisitas(where, 0, LIMITE_DA_LISTA);
  return visitas.map((v) => buildVisitaDoCliente(serializeVisit(v, agora)));
}

/** The report of a visit of the account's entity; `null` for any other (including cancelled). */
export async function readVisitaDaConta(conta: ContaDoPortal, visitId: string): Promise<VisitaDoCliente | null> {
  if (!conta.entityId || !isUuid(visitId)) return null;
  const visita = await findVisita(conta.workspaceId, visitId);
  if (!visita || visita.entityId !== conta.entityId || visita.status === VISIT_STATUS.CANCELADA) return null;
  return buildVisitaDoCliente(serializeVisit(visita, new Date(), await findDetalhesDaVisita(visita)));
}
