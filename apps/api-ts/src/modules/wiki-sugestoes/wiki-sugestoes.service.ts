/**
 * Quality wiki suggestions for whoever opens a request: the pages
 * similar to the described problem and what to do, answered by the
 * Quality AI (`clientes/ia-da-quality.ts`).
 *
 * Never breaks the screen: a service that is down, erroring or slow becomes an empty list
 * or a `null` suggestion with the reason. The customer's report leaving for the AI
 * (`resolver/`) goes on the LGPD trail, counted and not copied.
 */
import {
  askIaDaQuality,
  findDocumentoDaWiki,
  listDocumentosDaWiki,
  readConfigDaIaDaQuality,
  readDestino,
  searchWiki,
  type ConfigDaIaDaQuality,
} from "@modules/wiki-sugestoes/clientes/ia-da-quality";
import { findSistemaDaBusca } from "@modules/wiki-sugestoes/sistema-da-busca.dao";
import {
  buildConsultaDaWiki,
  buildPerguntaDeResolucao,
  buildReadUrlDaPagina,
  LIMITE_DE_PAGINAS_DA_WIKI,
  mapSugestaoDaWiki,
  MOTIVO_DA_SUGESTAO,
  prioritizePaginasDoSistema,
  readIdsPorCaminho,
  readPaginasDaBusca,
  readRespostaDaIa,
  type PaginaDaIaDaQuality,
  type PedidoDeResolucao,
  type RespostaDaIa,
  type SugestaoDaWiki,
} from "@modules/wiki-sugestoes/wiki-sugestoes.rules";
import { isUuid } from "@modules/pos-atendimento/pos-atendimento.rules";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit } from "@utils/audit";

type Espaco = { id: string; slug: string };
type Solicitante = { id: string; email?: string | null };
type Cabecalhos = Record<string, string | undefined>;

export type SugestaoDeSolucao = RespostaDaIa | { sugestao: null; motivo: string };

/** LGPD: the customer's report went out to the Quality AI. Records how much and where to, not the content. */
const saveTrilhaDaSaida = (args: {
  espaco: Espaco;
  user: Solicitante;
  headers: Cabecalhos;
  config: ConfigDaIaDaQuality;
  paginaId: string | undefined;
  metadata: Record<string, unknown>;
}) =>
  recordAudit({
    workspaceId: args.espaco.id,
    entity: AUDIT_ENTITIES.PAGE,
    entityId: args.paginaId ?? args.espaco.id,
    action: AUDIT_ACTIONS.EXPORT,
    actor: args.user,
    headers: args.headers,
    metadata: { servico: "wiki-sugestoes", destino: readDestino(args.config), ...args.metadata },
  });

/** The chosen system, when it is a live system in the workspace. */
const readSistema = (espaco: Espaco, projectId: string) =>
  isUuid(projectId) ? findSistemaDaBusca(espaco.id, projectId) : Promise.resolve(null);

/** The search summary is almost always empty: the excerpt comes from the page content. */
const readConteudo = async (config: ConfigDaIaDaQuality, pagina: PaginaDaIaDaQuality) =>
  pagina.summary ? "" : ((await findDocumentoDaWiki(config, pagina.id))?.content ?? "");

/** Up to 5 Quality wiki pages similar to the text; with no useful term, an empty list without calling the service. */
export async function findSugestoesDaWiki(args: {
  espaco: Espaco;
  texto: string;
  projectId: string;
}): Promise<SugestaoDaWiki[]> {
  const consulta = buildConsultaDaWiki(args.texto);
  if (!consulta) return [];

  // No LGPD trail here: only the terms leave (up to 8), and each pause in typing
  // is a search. The trail lives in `resolver/`, where the whole report leaves.
  const config = readConfigDaIaDaQuality();
  const [corpo, sistema] = await Promise.all([searchWiki(config, consulta), readSistema(args.espaco, args.projectId)]);
  const paginas = prioritizePaginasDoSistema(readPaginasDaBusca(corpo), sistema).slice(0, LIMITE_DE_PAGINAS_DA_WIKI);
  const conteudos = await Promise.all(paginas.map((pagina) => readConteudo(config, pagina)));
  return paginas.map((pagina, i) => mapSugestaoDaWiki(pagina, config.urlDoInforme, conteudos[i]));
}

const withoutSugestao = (motivo: string): SugestaoDeSolucao => ({ sugestao: null, motivo });

/** The titles of the chosen pages, to cite in the question; a page that does not come back is left out. */
const readTitulos = async (config: ConfigDaIaDaQuality, ids: string[]) => {
  const documentos = await Promise.all(ids.map((id) => findDocumentoDaWiki(config, id)));
  return documentos.map((documento) => documento?.title ?? "").filter(Boolean);
};

/** What to do about the problem, answered by the Quality AI using the wiki knowledge base. */
export async function resolveSugestaoDaWiki(args: {
  espaco: Espaco;
  user: Solicitante;
  headers: Cabecalhos;
  pedido: PedidoDeResolucao;
}): Promise<SugestaoDeSolucao> {
  const { pedido } = args;
  if (!pedido.texto) return withoutSugestao(MOTIVO_DA_SUGESTAO.semTexto);

  const config = readConfigDaIaDaQuality();
  const titulos = await readTitulos(config, pedido.paginaIds);
  await saveTrilhaDaSaida({
    ...args,
    config,
    paginaId: pedido.paginaIds[0],
    metadata: {
      operacao: "resolucao",
      caracteres_enviados: pedido.texto.length,
      paginas_enviadas: pedido.paginaIds,
    },
  });
  // The AI cites pages only by path; the document list gives the id the report opens.
  const [corpo, documentos] = await Promise.all([
    askIaDaQuality(config, buildPerguntaDeResolucao(pedido.texto, titulos)),
    listDocumentosDaWiki(config),
  ]);
  const resposta = readRespostaDaIa(corpo, buildReadUrlDaPagina(config, readIdsPorCaminho(documentos)));
  return resposta ?? withoutSugestao(MOTIVO_DA_SUGESTAO.semIa);
}
