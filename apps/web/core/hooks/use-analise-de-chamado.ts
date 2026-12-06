/**
 * The ticket analysis at save time — Part 2 of the contract in
 * `.claude/CONTRATO_IA_REQUISITOS.md`.
 *
 * Unlike the ghost text, which asks on its own while typing, this
 * query is an **action**: it comes from clicking save. Hence `useSWRMutation`
 * (`trigger`/`isMutating`/`reset`) instead of `useSWR` — same library, the
 * side of it that exists for mutation triggered by people.
 *
 * Whoever calls wraps their own save:
 *
 * ```ts
 * if (!(await liberarSalvamento())) return;   // the panel appears; the next click saves
 * await salvarDeVerdade();
 * descartar();
 * ```
 *
 * Two guarantees that are not negotiable:
 *
 * 1. **The AI never prevents work.** It failed, was slow or came back empty →
 *    `liberarSalvamento()` returns `true`, even in `exigir` mode. With no
 *    score, it does not block.
 * 2. **A disabled feature costs nothing.** With no active configuration no
 *    request goes out and no pixel is reserved on the screen.
 */
import { useCallback, useMemo, useRef } from "react";
import useSWRMutation from "swr/mutation";
// hooks
import { useConfiguracaoDeIa } from "@/hooks/use-configuracao-de-ia";
// services
import type {
  TAnaliseDeChamado,
  TCampoDeAnalise,
  TPedidoDeAnalise,
} from "@/services/analise-de-chamado.service";
import analiseDeChamadoService, { SEM_ANALISE, temAlgoADizer } from "@/services/analise-de-chamado.service";
import type { TModoDeAnalise } from "@/services/configuracao-de-ia.service";
import type { TContextoDeRequisito } from "@/services/sugestao-de-requisito.service";

export const ANALISE_DE_CHAMADO_KEY = (workspaceSlug: string, campo: TCampoDeAnalise, alvo: string) =>
  `ANALISE_DE_CHAMADO_${workspaceSlug}_${campo}_${alvo}`;

type TEstrategiaDeModo = {
  /** Waits for the analysis before deciding? Silent mode waits for no one. */
  aguarda: boolean;
  /** With an analysis that has something to say, does the save go ahead anyway? */
  liberaApos: (analise: TAnaliseDeChamado, minimo: number) => boolean;
  /** With the panel already on screen, does the next click save? */
  insiste: boolean;
};

const ESTRATEGIA: Record<TModoDeAnalise, TEstrategiaDeModo> = {
  // Mostra o que achou e devolve o controle; quem quiser salvar assim mesmo
  // clica de novo.
  avisar: { aguarda: true, liberaApos: () => false, insiste: true },
  // Below the minimum, saving is blocked. A missing score is not a low score:
  // a service that is down lets it through.
  exigir: {
    aguarda: true,
    liberaApos: (analise, minimo) => analise.aceitacao === null || analise.aceitacao >= minimo,
    insiste: false,
  },
  // Analyzes and stores, without interrupting — neither with a wait, nor with a panel.
  silencioso: { aguarda: false, liberaApos: () => true, insiste: true },
};

type TConteudo = {
  titulo?: string;
  descricao?: string;
  comentario?: string;
};

type TParametros = {
  workspaceSlug: string | undefined;
  campo: TCampoDeAnalise;
  /** One of the two: the project on opening, the ticket on a comment. */
  projectId?: string | null;
  issueId?: string | null;
  entityId?: string | null;
  tipo?: string | null;
  /** What will be saved, already as plain text. */
  conteudo: TConteudo;
  contexto: TContextoDeRequisito;
};

const temConteudo = (conteudo: TConteudo): boolean =>
  [conteudo.titulo, conteudo.descricao, conteudo.comentario].some((texto) => (texto ?? "").trim().length > 0);

export const useAnaliseDeChamado = (params: TParametros) => {
  const { workspaceSlug, campo, projectId, issueId, entityId, tipo, conteudo, contexto } = params;
  const { configuracao } = useConfiguracaoDeIa(workspaceSlug);

  const alvo = projectId ?? issueId ?? "";
  const permitidoNoCampo = campo !== "comentario" || configuracao.analise_em_comentarios;
  const habilitada = Boolean(workspaceSlug) && Boolean(alvo) && configuracao.analise_ativa && permitidoNoCampo;

  const {
    data,
    error,
    isMutating,
    trigger,
    reset: descartar,
  } = useSWRMutation(
    habilitada && workspaceSlug ? ANALISE_DE_CHAMADO_KEY(workspaceSlug, campo, alvo) : null,
    (_chave: string, { arg }: { arg: TPedidoDeAnalise }) => analiseDeChamadoService.analisar(workspaceSlug ?? "", arg)
  );

  const montarPedido = useCallback(
    (): TPedidoDeAnalise => ({
      campo,
      project_id: projectId ?? undefined,
      issue_id: issueId ?? undefined,
      titulo: conteudo.titulo,
      descricao: conteudo.descricao,
      comentario: conteudo.comentario,
      tipo: tipo ?? undefined,
      entity_id: entityId ?? undefined,
      contexto,
    }),
    [campo, projectId, issueId, entityId, tipo, conteudo, contexto]
  );

  /**
   * The exact content that generated the analysis currently on screen.
   *
   * Without this, editing the text after analyzing and clicking save stored the
   * ticket with the verdict of the PREVIOUS text — the analysis was valid for something that
   * no longer exists. It is the most common case of all: the person reads what is missing,
   * fixes it, and saves.
   */
  const conteudoAnalisado = useRef<string | null>(null);
  const assinatura = JSON.stringify(conteudo);
  const vereditoVencido = conteudoAnalisado.current !== null && conteudoAnalisado.current !== assinatura;

  /** Never rejects: the neutral answer is a valid answer. */
  const pedir = useCallback(async (): Promise<TAnaliseDeChamado> => {
    try {
      const resposta = (await trigger(montarPedido())) ?? SEM_ANALISE;
      conteudoAnalisado.current = JSON.stringify(conteudo);
      return resposta;
    } catch {
      return SEM_ANALISE;
    }
  }, [trigger, montarPedido, conteudo]);

  const analise = data ?? null;
  const estrategia = ESTRATEGIA[configuracao.modo];

  // The silent mode panel does not exist, even with an analysis in hand.
  const mostrarPainel = Boolean(
    habilitada && configuracao.modo !== "silencioso" && analise && temAlgoADizer(analise)
  );

  const bloqueado = Boolean(
    habilitada &&
      configuracao.modo === "exigir" &&
      // Text edited after the analysis unlocks the button: otherwise the person
      // fixes what was missing and gets stuck, with no way to request a new analysis.
      !vereditoVencido &&
      analise &&
      analise.aceitacao !== null &&
      analise.aceitacao < configuracao.minimo_aceitacao
  );

  /** `true` = can save now. `false` = the panel is on screen; read and decide. */
  const liberarSalvamento = useCallback(async (): Promise<boolean> => {
    if (!habilitada || !temConteudo(conteudo)) return true;
    if (!estrategia.aguarda) {
      void pedir();
      return true;
    }
    // A panel on screen already counts as "read and decided" — but only while the text
    // is the same one that was analyzed. If it changed, analyze again.
    if (mostrarPainel && estrategia.insiste && !vereditoVencido) return true;
    const resultado = await pedir();
    if (!temAlgoADizer(resultado)) return true;
    return estrategia.liberaApos(resultado, configuracao.minimo_aceitacao);
  }, [habilitada, conteudo, estrategia, mostrarPainel, vereditoVencido, pedir, configuracao.minimo_aceitacao]);

  return useMemo(
    () => ({
      analise,
      configuracao,
      /** Save button in loading state while the AI responds. */
      analisando: isMutating,
      mostrarPainel,
      bloqueado,
      liberarSalvamento,
      reanalisar: pedir,
      descartar: () => {
        conteudoAnalisado.current = null;
        descartar();
      },
      error,
    }),
    [analise, configuracao, isMutating, mostrarPainel, bloqueado, liberarSalvamento, pedir, descartar, error]
  );
};
