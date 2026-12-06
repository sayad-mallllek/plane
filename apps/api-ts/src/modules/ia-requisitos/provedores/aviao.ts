/**
 * `aviao` provider — the local requirements model, native contract format.
 *
 * `POST {base}/sugerir`, `POST {base}/analisar` and `POST {base}/melhorar`,
 * authenticated by `X-API-Key`. It is the only one that already returns everything ready: the
 * methodology is in the model and the acceptance score comes from the service's
 * deterministic checklist, not from the prompt.
 *
 * This also applies to what accompanies the improvement proposal — the guard's `avisos`
 * and the `antes`/`depois` score (Part 3 of the contract): they are the service's calculations,
 * so only this format brings them. In the others they arrive absent, and stay
 * absent.
 */

import type {ConfigIaRequisitos} from "@modules/ia-requisitos/config";
import {
  postarJson,
  sanitizarAnaliseNativa,
  sanitizarMelhoriaNativa,
  sanitizarRespostaNativa,
} from "@modules/ia-requisitos/provedores/comum";
import {
  ANALISE_VAZIA,
  MELHORIA_VAZIA,
  RESPOSTA_VAZIA,
  type PedidoAnalise,
  type PedidoIa,
  type PedidoMelhoria,
  type ProvedorDeIa,
  type RespostaAnalise,
  type RespostaIa,
  type RespostaMelhoria,
} from "@modules/ia-requisitos/tipos";

export function criarProvedorAviao(cfg: ConfigIaRequisitos): ProvedorDeIa {
  /** The native format sends the request as is: both sides speak the contract. */
  const chamar = (caminho: string, corpo: unknown, tempoLimiteMs = cfg.tempoLimiteMs) =>
    postarJson({
      url: `${cfg.urlBase}${caminho}`,
      cabecalhos: {"X-API-Key": cfg.chave},
      corpo,
      tempoLimiteMs,
      destino: cfg.destino,
    });

  return {
    formato: "aviao",
    async sugerir(pedido: PedidoIa): Promise<RespostaIa> {
      const corpo = await chamar("/sugerir", pedido);
      return corpo === null ? RESPOSTA_VAZIA : sanitizarRespostaNativa(corpo);
    },
    async analisar(pedido: PedidoAnalise): Promise<RespostaAnalise> {
      const corpo = await chamar("/analisar", pedido);
      return corpo === null ? ANALISE_VAZIA : sanitizarAnaliseNativa(corpo);
    },
    async melhorar(pedido: PedidoMelhoria): Promise<RespostaMelhoria> {
      const corpo = await chamar("/melhorar", pedido, cfg.tempoLimiteMelhoriaMs);
      return corpo === null ? MELHORIA_VAZIA : sanitizarMelhoriaNativa(corpo, pedido.texto);
    },
  };
}
