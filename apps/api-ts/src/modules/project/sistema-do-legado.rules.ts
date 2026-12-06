/**
 * How a legacy system (`quality_site.sistemas`) becomes a system in Plane.
 * Pure rules: applied by `scripts/migrate-sac.ts` (import) and
 * `scripts/ajustar-sistemas-do-legado.ts` (fixing what was already imported).
 */

export type SistemaDoLegado = {
  sistemas_id: number;
  sistemas_nome: string | null;
  sistemas_apelido: string | null;
  categoria: number | null;
};

/** Category 3 = web system. The intranet shows "(WEB)"; here it goes in the name. */
const CATEGORIA_WEB = 3;
const TAMANHO_DO_NOME = 255;
const DIZ_WEB = /\bweb\b/i;
/** Trailing note in parentheses: "GED (descontinuado)". */
const OBSERVACAO_FINAL = /^(.*?)\s*(\([^()]*\))$/;

/**
 * Systems the intranet hides in the system selector (fixed list in
 * funcoesAjaxTickets.php and funcoesAjaxChatCliente.php). In the legacy system all are
 * status 1; these are the ones no longer served. In Plane they are archived.
 */
const SISTEMAS_INATIVOS_NO_LEGADO: ReadonlySet<number> = new Set([65, 12, 70, 55, 21, 22, 24, 103, 104, 105]);

export const isSistemaInativoNoLegado = (sistemasId: number): boolean => SISTEMAS_INATIVOS_NO_LEGADO.has(sistemasId);

const addIndicadorWeb = (nome: string): string => {
  if (DIZ_WEB.test(nome)) return nome;
  const comObservacao = OBSERVACAO_FINAL.exec(nome);
  if (!comObservacao) return `${nome} Web`;
  return `${comObservacao[1]} Web ${comObservacao[2]}`;
};

export const buildNomeDoSistema = (sistema: SistemaDoLegado): string => {
  const nome = (sistema.sistemas_apelido || sistema.sistemas_nome || `Sistema ${sistema.sistemas_id}`).trim();
  const comIndicador = sistema.categoria === CATEGORIA_WEB ? addIndicadorWeb(nome) : nome;
  return comIndicador.slice(0, TAMANHO_DO_NOME);
};

type SistemaNoPlane = { name: string; archivedAt: Date | null };
export type AjusteDoSistema = { name?: string; archivedAt?: Date };

/** The name the old import used to write (without the web indicator). */
const readNomeImportado = (sistema: SistemaDoLegado): string => buildNomeDoSistema({ ...sistema, categoria: null });

/**
 * What changes in an already imported system. Only renames those that still have the
 * imported name: a name changed by hand in Plane stays. Only archives, never unarchives:
 * reactivating a system is up to whoever administers.
 */
export const buildAjusteDoSistema = (
  projeto: SistemaNoPlane,
  sistema: SistemaDoLegado,
  agora: Date
): AjusteDoSistema => {
  const nome = buildNomeDoSistema(sistema);
  // The old import did not trim the trailing space ("Licitação ").
  const renomear = projeto.name !== nome && projeto.name.trim() === readNomeImportado(sistema);
  const arquivar = projeto.archivedAt === null && isSistemaInativoNoLegado(sistema.sistemas_id);
  return {
    ...(renomear ? { name: nome } : {}),
    ...(arquivar ? { archivedAt: agora } : {}),
  };
};
