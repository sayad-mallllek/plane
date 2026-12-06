import type { TRoleAction } from "@/services/roles.service";

export type TActionGroup = { label: string; actions: TRoleAction[] };

/**
 * Groups the backend catalog by the `group` of each action, in the order it
 * arrives. A new action registered in the backend shows up here by itself, in its group.
 */
export const groupActionCatalog = (catalog: TRoleAction[]): TActionGroup[] =>
  catalog.reduce<TActionGroup[]>((grupos, acao) => {
    const grupo = grupos.find((g) => g.label === acao.group);
    if (grupo) grupo.actions.push(acao);
    if (!grupo) grupos.push({ label: acao.group, actions: [acao] });
    return grupos;
  }, []);
