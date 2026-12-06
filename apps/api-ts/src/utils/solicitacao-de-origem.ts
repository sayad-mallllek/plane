/**
 * The request the ticket was born from, as the ticket detail shows it.
 *
 * Request and ticket are the SAME row of `issues`: triage only adds
 * the link in `intake_issues` (see `createSolicitacao` in @utils/intake and the
 * portal in modules/portal/solicitacoes). The ticket "came from a request"
 * when that link exists and is alive.
 *
 * The ORIGINAL text is that of the oldest description version: each version stores the
 * state from BEFORE an edit (see @utils/versoes-da-descricao). A ticket with no
 * versions never had its description rewritten, so the current text is the original, and
 * the panel says so. The requested priority comes from the first priority change
 * in the history by the same reasoning.
 *
 * The queries live in the ticket GET include (`ISSUE_BY_ID_INCLUDE` in
 * @utils/serialize); here only pure rules.
 *
 * `aberta_por_id` and `is_resolvida_nao_vista` let the screen mark the resolved
 * request as seen when whoever opened it looks at the original request (the number in the
 * Request/Triage menu, see @utils/situacao-da-solicitacao).
 */
import { isResolvidaNaoVista } from "@utils/situacao-da-solicitacao";

export type OrigemDaSolicitacao = "chat" | "portal" | "app";

/** The ticket's `external_source` beats `intake_issues.source`: the chat opens through the team's triage ("in-app"). */
const ORIGEM_POR_MARCA: Record<string, OrigemDaSolicitacao> = { chat: "chat", portal: "portal" };

export function resolveOrigemDaSolicitacao(marcas: {
  source: string | null;
  externalSource: string | null;
}): OrigemDaSolicitacao {
  return ORIGEM_POR_MARCA[marcas.externalSource ?? ""] ?? ORIGEM_POR_MARCA[marcas.source ?? ""] ?? "app";
}

type VinculoComATriagem = { deletedAt: Date | null };

export const hasSolicitacaoDeOrigem = (vinculos: VinculoComATriagem[] | undefined): boolean =>
  (vinculos ?? []).some((v) => !v.deletedAt);

export type TextoOriginal = { html: string; isTextoAtual: boolean };

export function pickTextoOriginal(
  versaoMaisAntiga: { descriptionHtml: string | null } | null | undefined,
  atual: string
): TextoOriginal {
  if (versaoMaisAntiga?.descriptionHtml) return { html: versaoMaisAntiga.descriptionHtml, isTextoAtual: false };
  return { html: atual, isTextoAtual: true };
}

export const pickPrioridadePedida = (
  primeiraTroca: { oldValue: string | null } | null | undefined,
  atual: string
): string => primeiraTroca?.oldValue ?? atual;

export type ChamadoComOrigem = {
  name: string;
  priority: string;
  descriptionHtml: string;
  externalSource: string | null;
  createdBy?: { displayName: string | null } | null;
  entity?: { name: string } | null;
  portalRequest?: { account: { name: string } | null } | null;
  moduleIssues?: Array<{ module: { name: string } | null }>;
  /** The oldest version first. */
  versions?: Array<{ descriptionHtml: string | null; name: string | null }>;
  /** The priority changes, the oldest first. */
  activities?: Array<{ oldValue: string | null }>;
  state?: { group: string | null } | null;
  intakeIssues?: Array<{
    id: string;
    createdAt: Date;
    source: string;
    deletedAt: Date | null;
    createdById?: string | null;
    status?: number;
    vistoPeloSolicitanteEm?: Date | null;
  }>;
};

export type SolicitacaoDoChamado = {
  id: string;
  aberta_em: string;
  aberta_por: string | null;
  origem: OrigemDaSolicitacao;
  entidade: string | null;
  modulo: string | null;
  prioridade: string;
  titulo: string;
  descricao_html: string;
  is_texto_atual: boolean;
  aberta_por_id: string | null;
  is_resolvida_nao_vista: boolean;
};

export function buildSolicitacaoDoChamado(chamado: ChamadoComOrigem): SolicitacaoDoChamado | null {
  const vinculo = (chamado.intakeIssues ?? []).find((v) => !v.deletedAt);
  if (!vinculo) return null;
  const versao = chamado.versions?.[0];
  const texto = pickTextoOriginal(versao, chamado.descriptionHtml);
  return {
    id: vinculo.id,
    aberta_em: vinculo.createdAt.toISOString(),
    aberta_por: chamado.createdBy?.displayName ?? chamado.portalRequest?.account?.name ?? null,
    origem: resolveOrigemDaSolicitacao({ source: vinculo.source, externalSource: chamado.externalSource }),
    entidade: chamado.entity?.name ?? null,
    modulo: chamado.moduleIssues?.find((m) => m.module)?.module?.name ?? null,
    prioridade: pickPrioridadePedida(chamado.activities?.[0], chamado.priority),
    titulo: (texto.isTextoAtual ? null : versao?.name) ?? chamado.name,
    descricao_html: texto.html,
    is_texto_atual: texto.isTextoAtual,
    aberta_por_id: vinculo.createdById ?? null,
    is_resolvida_nao_vista: isResolvidaNaoVista({
      status: vinculo.status ?? -2,
      grupoDaEtapa: chamado.state?.group ?? null,
      vistoPeloSolicitanteEm: vinculo.vistoPeloSolicitanteEm ?? null,
    }),
  };
}
