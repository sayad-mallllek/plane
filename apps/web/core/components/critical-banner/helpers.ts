/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { generateIssueDetailLink } from "@plane/utils";
import { buildLinkDaSolicitacao } from "@/components/inbox/global/link-da-solicitacao";
import { isPrioridadeUrgente } from "@/helpers/prioridade.helper";
import type { RealtimeEvent } from "@/hooks/use-realtime";

const isEventoDeChamado = (event: RealtimeEvent) => event.entity === "issue";

const isChamadoNaFaixa = (event: RealtimeEvent, idsNaFaixa: readonly string[]) =>
  Boolean(event.id) && idsNaFaixa.includes(event.id as string);

// // A publisher that does not send the priority (portal, triage) does not say whether the ticket
// // is urgent; when in doubt the banner fetches again, which is cheap.
const isPrioridadeDesconhecida = (event: RealtimeEvent) => event.priority === undefined || event.priority === null;

const isChamadoUrgente = (event: RealtimeEvent) => isPrioridadeUrgente(event.priority);

/**
 * Can the event change the urgent banner? A ticket already in the banner may have
 * left (priority lowered, stage completed, deleted); a ticket from outside only enters
 * if it is urgent.
 */
export const isEventoDaFaixaDeUrgentes = (event: RealtimeEvent, idsNaFaixa: readonly string[]) =>
  isEventoDeChamado(event) &&
  (isChamadoNaFaixa(event, idsNaFaixa) || isPrioridadeDesconhecida(event) || isChamadoUrgente(event));

type UrgenteNaFaixa = { state: { name: string } | null; setor: string | null };

/** Where the ticket is: the stage and the department, so whoever opened it knows who has the request. */
export const buildOndeEstaNaFaixa = (urgente: UrgenteNaFaixa): string =>
  [urgente.state?.name, urgente.setor].filter(Boolean).join(" · ");

type UrgenteComDestino = { id: string; project: { id: string } | null; solicitacao_status: number | null };

/** Accepted (1) or served (3): the request has already become work and the click goes to the ticket. */
const STATUS_JA_ACEITOS: ReadonlySet<number> = new Set([1, 3]);

const isSolicitacaoAguardando = (status: number | null): boolean => status !== null && !STATUS_JA_ACEITOS.has(status);

/**
 * Where the banner click leads: to the request (accept or refuse) while
 * it has not been accepted; to the ticket after that, or when it was born without a request.
 */
export const buildDestinoNaFaixa = (urgente: UrgenteComDestino, workspaceSlug: string): string =>
  isSolicitacaoAguardando(urgente.solicitacao_status)
    ? buildLinkDaSolicitacao(workspaceSlug, { projectId: urgente.project?.id ?? "", issueId: urgente.id })
    : generateIssueDetailLink({ workspaceSlug, projectId: urgente.project?.id, issueId: urgente.id });
