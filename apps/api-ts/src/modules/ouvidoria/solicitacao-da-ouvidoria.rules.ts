/**
 * Request created from the ombudsman (new intranet tests 3,
 * 11/19/2026), no database: the text the request carries, who can be the
 * agent and how the process appears in the ombudsman.
 */
import { OUVIDORIA_KIND_LABEL, type OuvidoriaKind } from "@modules/ouvidoria/ouvidoria.rules";
import { escapeHtml } from "@utils/email-template";
import { createFieldError } from "@utils/field-error";
import { readSituacao } from "@utils/situacao-da-solicitacao";

type Ouvidoria = { kind: string; name: string; phone: string | null; message: string; protocol: string | null };

const rotuloDoTipo = (kind: string) => OUVIDORIA_KIND_LABEL[kind as OuvidoriaKind] ?? kind;

export const buildTituloDaOuvidoria = (o: Ouvidoria, titulo?: unknown): string => {
  const digitado = typeof titulo === "string" ? titulo.trim() : "";
  return (digitado || `${rotuloDoTipo(o.kind)} from the ombudsman: ${o.name}`).slice(0, 255);
};

/** The ombudsman report, escaped: it came from outside (chat bot). */
export const buildDescricaoDaOuvidoria = (o: Ouvidoria): string => {
  const quem = [o.name, o.phone].filter(Boolean).join(", ");
  const protocolo = o.protocol ? ` Protocol ${escapeHtml(o.protocol)}.` : "";
  return [
    `<p><strong>${escapeHtml(rotuloDoTipo(o.kind))} from the ombudsman.</strong> ${escapeHtml(quem)}.${protocolo}</p>`,
    `<p>${escapeHtml(o.message).replace(/\n/g, "<br />")}</p>`,
  ].join("");
};

export const MENSAGEM_ATENDENTE_INVALIDO = "Choose someone from Service (who opens requests).";
export const MENSAGEM_JA_TEM_SOLICITACAO = "This ombudsman case already has a request.";

export const requireAtendente = (podeAbrirSolicitacao: boolean): void => {
  if (podeAbrirSolicitacao) return;
  throw createFieldError("atendente_id", MENSAGEM_ATENDENTE_INVALIDO);
};

/** The status in the ombudsman's language, from the same cut as the Requests tabs. */
const ROTULO_DA_SITUACAO: Record<string, string> = {
  "-3": "In service",
  "-2": "Pending",
  "-1": "Rejected",
  "0": "Deferred",
  "1": "Accepted",
  "2": "Duplicate",
  "3": "Fulfilled",
  concluido: "Completed",
};

/** What each ticket activity counts as in the process. An activity that is not here does not appear. */
const EVENTOS_DO_PROCESSO: Record<string, (a: Atividade) => string> = {
  issue: () => "Request created",
  solicitacao_encaminhada: () => "Forwarded to triage",
  state: (a) => `Stage: ${a.newValue ?? ""}`.trim(),
  solicitacao_atendida: () => "Fulfilled",
};

type Atividade = { field: string | null; newValue: string | null; createdAt: Date };

export type SolicitacaoDaOuvidoria = {
  id: string;
  name: string;
  projectId: string;
  sequenceId: number;
  project: { identifier: string; name: string } | null;
  state: { group: string; name: string } | null;
  assignees: { assigneeId: string }[];
  intakeIssues: { status: number }[];
  activities: Atividade[];
};

export const serializeSolicitacaoDaOuvidoria = (s: SolicitacaoDaOuvidoria) => {
  const status = s.intakeIssues[0]?.status ?? -2;
  // One closed in service is fulfilled without leaving triage: "concluido" here would mean a completed ticket.
  const chave = s.state?.group === "triage" ? String(status) : readSituacao(status, s.state?.group ?? null);
  return {
    issue_id: s.id,
    project_id: s.projectId,
    numero: `${s.project?.name ?? ""} · ${s.project?.identifier ?? ""}-${s.sequenceId}`,
    titulo: s.name,
    situacao: ROTULO_DA_SITUACAO[chave] ?? chave,
    etapa: s.state?.name ?? null,
    atendente: s.assignees[0]?.assigneeId ?? null,
    processo: s.activities
      .filter((a) => a.field && EVENTOS_DO_PROCESSO[a.field])
      .map((a) => ({ evento: EVENTOS_DO_PROCESSO[a.field as string](a), em: a.createdAt.toISOString() })),
  };
};
