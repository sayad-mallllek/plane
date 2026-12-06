/**
 * The department each ticket is in, read from the workspace Roles matrix (see
 * setor-do-chamado.rules). Single source for the urgent strip and the request
 * list.
 */
import { findFuncaoDosMembros, findFuncoesDoEspaco, findTransicoesPermitidas } from "@modules/urgentes/urgentes.dao";
import {
  buildDonosPorEtapa,
  buildSetorDoChamado,
  findSetorDaTriagem,
  type FuncaoDoEspaco,
} from "@modules/urgentes/setor-do-chamado.rules";

export type ChamadoParaSetor = {
  id: string;
  state: { name: string; group: string } | null;
  assigneeIds: string[];
};

const readPermissoes = (valor: unknown): string[] =>
  Array.isArray(valor) ? valor.filter((p): p is string => typeof p === "string") : [];

/** Ticket → department (or `null` when the matrix does not say). */
export async function findSetoresDosChamados(
  workspaceId: string,
  chamados: ChamadoParaSetor[]
): Promise<Map<string, string | null>> {
  const pessoas = [...new Set(chamados.flatMap((c) => c.assigneeIds))];
  const [funcoesBrutas, transicoes, funcaoDosMembros] = await Promise.all([
    findFuncoesDoEspaco(workspaceId),
    findTransicoesPermitidas(workspaceId),
    findFuncaoDosMembros(workspaceId, pessoas),
  ]);
  const funcoes: FuncaoDoEspaco[] = funcoesBrutas.map((f) => ({
    id: f.id,
    name: f.name,
    level: f.level,
    permissions: readPermissoes(f.permissions),
  }));
  const nomeDaFuncao = new Map(funcoes.map((f) => [f.id, f.name]));
  const setorPorPessoa = new Map(
    funcaoDosMembros.map((m) => [m.memberId, nomeDaFuncao.get(m.workflowRoleId ?? "") ?? ""])
  );
  const contexto = {
    donosPorEtapa: buildDonosPorEtapa(transicoes, funcoes),
    setorDaTriagem: findSetorDaTriagem(funcoes),
  };
  return new Map(
    chamados.map((chamado) => [
      chamado.id,
      buildSetorDoChamado(
        {
          etapa: chamado.state?.name ?? "",
          grupo: chamado.state?.group ?? "",
          setoresDosResponsaveis: chamado.assigneeIds.map((id) => setorPorPessoa.get(id) ?? "").filter(Boolean),
        },
        contexto
      ),
    ])
  );
}
