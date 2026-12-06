/**
 * Which department the ticket is in. In the legacy system this was a column (`chamados_setor`);
 * here it comes from the Roles matrix, so changing the rules in the UI changes what
 * people see, with no hard-coded department list in the code:
 *
 *   - in triage, the department that triages (`intake.review`). Admin and Manager also
 *     triage, so the MOST SPECIFIC one wins: the lowest level;
 *   - in other stages, the assignee's department, when it owns the stage
 *     (can move the ticket out of it). The agent who opened the ticket stays assignee after
 *     acceptance and must not make the ticket look like it is in Service;
 *   - with no owning assignee, the stage owners.
 */

export type FuncaoDoEspaco = { id: string; name: string; level: number; permissions: string[] };
export type TransicaoPermitida = { fromStateName: string; roleId: string };
export type DonosPorEtapa = Map<string, string[]>;

export type ChamadoNoSetor = { etapa: string; grupo: string; setoresDosResponsaveis: string[] };
export type ContextoDoSetor = { donosPorEtapa: DonosPorEtapa; setorDaTriagem: string | null };

const ACAO_DE_TRIAR = "intake.review";

const withoutRepetidos = (nomes: string[]) => [...new Set(nomes)];

const joinSetores = (nomes: string[]) => (nomes.length ? withoutRepetidos(nomes).join(" / ") : null);

/** The most specific role that triages: the lowest level with `intake.review`. */
export const findSetorDaTriagem = (funcoes: FuncaoDoEspaco[]): string | null =>
  funcoes.filter((funcao) => funcao.permissions.includes(ACAO_DE_TRIAR)).toSorted((a, b) => a.level - b.level)[0]
    ?.name ?? null;

/** Stage → names of the roles that can move a ticket out of it, in level order. */
export const buildDonosPorEtapa = (transicoes: TransicaoPermitida[], funcoes: FuncaoDoEspaco[]): DonosPorEtapa => {
  const porId = new Map(funcoes.map((funcao) => [funcao.id, funcao]));
  const donos = new Map<string, FuncaoDoEspaco[]>();
  for (const { fromStateName, roleId } of transicoes) {
    const funcao = porId.get(roleId);
    if (!fromStateName || !funcao) continue;
    donos.set(fromStateName, [...(donos.get(fromStateName) ?? []), funcao]);
  }
  return new Map(
    [...donos].map(([etapa, lista]) => [
      etapa,
      withoutRepetidos(lista.toSorted((a, b) => a.level - b.level).map((f) => f.name)),
    ])
  );
};

const GRUPO_DA_TRIAGEM = "triage";

/** The department the ticket is in, or `null` when the matrix does not say. */
export const buildSetorDoChamado = (chamado: ChamadoNoSetor, contexto: ContextoDoSetor): string | null => {
  if (chamado.grupo === GRUPO_DA_TRIAGEM) return contexto.setorDaTriagem;
  const donos = contexto.donosPorEtapa.get(chamado.etapa) ?? [];
  const responsaveisDonos = chamado.setoresDosResponsaveis.filter((setor) => donos.includes(setor));
  if (responsaveisDonos.length) return joinSetores(responsaveisDonos);
  return joinSetores(donos.length ? donos : chamado.setoresDosResponsaveis);
};
