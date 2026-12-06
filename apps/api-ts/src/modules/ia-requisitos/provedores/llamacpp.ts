/**
 * `llamacpp` provider — the llama.cpp server in pure completion mode.
 *
 * `POST {base}/completion`, text in `.content`. It has no chat roles:
 * system and user become a single prompt.
 */

import type {ConfigIaRequisitos} from "@modules/ia-requisitos/config";
import {
  instrucaoDeAnaliseSistema,
  instrucaoDeAnaliseUsuario,
  instrucaoDeMelhoriaSistema,
  instrucaoDeMelhoriaUsuario,
  instrucaoDoSistema,
  instrucaoDoUsuario,
  interpretarAnaliseDoModelo,
  interpretarMelhoriaDoModelo,
  interpretarTextoDoModelo,
  postarJson,
} from "@modules/ia-requisitos/provedores/comum";
import type {
  PedidoAnalise,
  PedidoIa,
  PedidoMelhoria,
  ProvedorDeIa,
  RespostaAnalise,
  RespostaIa,
  RespostaMelhoria,
} from "@modules/ia-requisitos/tipos";

/** Generation ceiling for the suggestion: it is a short continuation, not an essay. */
const MAX_TOKENS_SUGESTAO = 320;
/** The analysis returns eight blocks, the reasons and the ready-made snippets — it fits more. */
const MAX_TOKENS_ANALISE = 900;
/** The improvement returns the entire rewritten text: the whole ticket has to fit. */
const MAX_TOKENS_MELHORIA = 2048;

export function criarProvedorLlamacpp(cfg: ConfigIaRequisitos): ProvedorDeIa {
  async function completar(
    sistema: string,
    usuario: string,
    maxTokens: number,
    tempoLimiteMs = cfg.tempoLimiteMs
  ): Promise<unknown> {
    const corpo = await postarJson({
      url: `${cfg.urlBase}/completion`,
      cabecalhos: cfg.chave ? {Authorization: `Bearer ${cfg.chave}`} : {},
      corpo: {
        prompt: `${sistema}\n\n${usuario}\n\nJSON:`,
        n_predict: maxTokens,
        temperature: 0.2,
        stream: false,
      },
      tempoLimiteMs,
      destino: cfg.destino,
    });
    return corpo === null ? null : corpo?.content;
  }

  return {
    formato: "llamacpp",
    async sugerir(pedido: PedidoIa): Promise<RespostaIa> {
      const texto = await completar(instrucaoDoSistema(), instrucaoDoUsuario(pedido), MAX_TOKENS_SUGESTAO);
      return interpretarTextoDoModelo(texto);
    },
    async analisar(pedido: PedidoAnalise): Promise<RespostaAnalise> {
      const texto = await completar(
        instrucaoDeAnaliseSistema(),
        instrucaoDeAnaliseUsuario(pedido),
        MAX_TOKENS_ANALISE,
      );
      return interpretarAnaliseDoModelo(texto);
    },
    // As in the other generic formats, the proposal comes without `avisos` and without an acceptance
    // score — the native service is what calculates them.
    async melhorar(pedido: PedidoMelhoria): Promise<RespostaMelhoria> {
      const texto = await completar(
        instrucaoDeMelhoriaSistema(),
        instrucaoDeMelhoriaUsuario(pedido),
        MAX_TOKENS_MELHORIA,
        cfg.tempoLimiteMelhoriaMs,
      );
      return interpretarMelhoriaDoModelo(texto, pedido.texto);
    },
  };
}
