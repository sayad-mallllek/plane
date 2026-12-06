/**
 * Filters and grouping for the "All tickets" views (23/11/2026).
 */
import type { IIssueDisplayFilterOptions, TWorkItemFilterExpression } from "@plane/types";

type FiltrosDaVisao = {
  isVisaoEstatica: boolean;
  daVisaoSalva: TWorkItemFilterExpression | undefined;
  atual: TWorkItemFilterExpression | undefined;
};

/**
 * A static view ("All tickets") has no saved filter: whatever the
 * bar already applied stands (the department template is reapplied when the screen opens, before the
 * view finishes loading). Resetting here made the search go out unfiltered, with
 * the chips on screen.
 */
export const readRichFiltersDaVisao = ({ isVisaoEstatica, daVisaoSalva, atual }: FiltrosDaVisao) =>
  isVisaoEstatica ? atual : daVisaoSalva;

type Agrupamento = Pick<IIssueDisplayFilterOptions, "group_by" | "sub_group_by">;

/** O agrupamento por grupo de estado, que misturava as etapas, vira o por etapa. */
const AGRUPAMENTO_SUBSTITUIDO: Record<string, IIssueDisplayFilterOptions["group_by"]> = {
  "state_detail.group": "state_detail.name",
};

const readSubstituto = (valor: IIssueDisplayFilterOptions["group_by"] | undefined) =>
  valor ? (AGRUPAMENTO_SUBSTITUIDO[valor] ?? valor) : valor;

export const readAgrupamentoDaVisaoGlobal = <A extends Agrupamento>(filtros: A): A => ({
  ...filtros,
  group_by: readSubstituto(filtros.group_by),
  sub_group_by: readSubstituto(filtros.sub_group_by),
});
