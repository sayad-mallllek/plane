/**
 * Stage "In service" (new intranet tests 3, 11/19/2026): the request
 * from the portal and the one created from the ombudsman start with Service, before
 * Quality triage. Pure rules; applied by `no-atendimento.service.ts`.
 */
import { createFieldError } from "@utils/field-error";
import { EProjectAction, roleCan, type EffectiveRole } from "@utils/permissions";
import type { RespostaEscrita } from "@modules/portal/resposta";
import { limparTextoDoCliente, textoSemMarcacao } from "@modules/portal/texto-rico";

/** `intake_issues.status` of the stage: below pending (-2), outside the triage queue. */
export const STATUS_NO_ATENDIMENTO = -3;

/** Whoever opens requests (Service) or whoever triages can forward or close. */
export const isQuemDecideNoAtendimento = (role: EffectiveRole): boolean =>
  roleCan(role, EProjectAction.INTAKE_CREATE) || roleCan(role, EProjectAction.INTAKE_REVIEW);

export const MENSAGEM_SEM_PERMISSAO = "Your role does not allow deciding the request in service.";
export const MENSAGEM_FORA_DO_ATENDIMENTO = "This request is no longer in service.";

export const MINIMO_DA_RESPOSTA = 10;
export const MENSAGEM_SEM_RESPOSTA = `Write the reply to the customer in at least ${MINIMO_DA_RESPOSTA} characters.`;

/** The closing reply, cleaned by the portal allowlist; too short is returned on the field. */
export const readRespostaDoEncerramento = (corpo: { resposta_html?: unknown }): RespostaEscrita => {
  const html = limparTextoDoCliente(corpo.resposta_html);
  const texto = textoSemMarcacao(html);
  if (texto.length < MINIMO_DA_RESPOSTA) throw createFieldError("resposta_html", MENSAGEM_SEM_RESPOSTA);
  return { html, texto };
};
