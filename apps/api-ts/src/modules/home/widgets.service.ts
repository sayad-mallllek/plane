/**
 * Service for the home widget grid preferences: reads what the person
 * saved in that workspace (migrating the old format) and saves the whole grid.
 * The route only resolves the workspace and session. Dependency injected for tests.
 */
import type { EscopoDaPessoa } from "@modules/home/painel.dao";
import type { WidgetsDao } from "@modules/home/widgets.dao";
import { buildDisplayFilters, parsePreferencias, readPreferenciasSalvas } from "@modules/home/widgets.rules";

export const createWidgetsService = ({ dao }: { dao: WidgetsDao }) => ({
  async read(escopo: EscopoDaPessoa) {
    return { widgets: readPreferenciasSalvas(await dao.readDisplayFilters(escopo)) };
  },

  /** Replaces the whole grid: the screen always sends the full list. */
  async save(escopo: EscopoDaPessoa, corpo: unknown) {
    const widgets = parsePreferencias(corpo);
    const existente = await dao.readDisplayFilters(escopo);
    await dao.saveDisplayFilters(escopo, buildDisplayFilters(existente, widgets));
    return { widgets };
  },
});
