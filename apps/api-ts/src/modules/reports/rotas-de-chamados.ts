/**
 * Routes of the ticket reports on milestones per stage.
 * Thin: they check `report.view`, read the filters and call the service of each
 * report. The older reports remain in `index.ts`.
 *
 * GET /workspaces/:slug/reports/
 *   milestones-by-user/          per-user breakdown with milestones (totals + sample)
 *   milestones-by-user/:userId/  one person's tickets, paginated
 *   returned/                    returned tickets (In Testing back to In Development)
 *   weekly-summary/              weekly summary: assignee × system × type
 *   balance/                     monthly or yearly balance with running total
 *   ticket-log/                  consolidated log (activities and comments)
 */
import { Elysia } from "elysia";
import { authPlugin } from "@middleware/auth";
import { EProjectAction, requireWorkspaceAction } from "@utils/permission-checks";
import { getWorkspaceOrFail } from "@utils/workspace";
import {
  findAnaliticoPorUsuario,
  findChamadosDoUsuario,
  readPagina,
  readPerfil,
  readPorPagina,
  readPorUsuario,
  readSituacao,
} from "@modules/reports/analitico-por-usuario/analitico-por-usuario.service";
import { findBalanco, readGranularidade } from "@modules/reports/balanco/balanco.service";
import { parseFilters, readTexto } from "@modules/reports/comum/filtros";
import { findDevolvidos } from "@modules/reports/devolvidos/devolvidos.service";
import { findLogDeChamados, readLimite } from "@modules/reports/log-chamados/log-chamados.service";
import { findSinteticoSemanal } from "@modules/reports/sintetico-semanal/sintetico-semanal.service";

/** The per-user breakdown filters, same for the listing and for one person's paginated list. */
const readParamsDoAnalitico = (workspaceId: string, query: Record<string, unknown>) => ({
  workspaceId,
  filtros: parseFilters(query),
  usuarioId: readTexto(query.user_id),
  perfil: readPerfil(query.perfil),
  situacao: readSituacao(query.situacao),
});

/** Workspace + `report.view`: the gate for every report. */
async function requireRelatorio(slug: string, userId: string) {
  const ws = await getWorkspaceOrFail(slug);
  await requireWorkspaceAction(ws.id, userId, EProjectAction.REPORT_VIEW);
  return ws;
}

export const reportsDeChamadosModule = new Elysia({ prefix: "/workspaces/:slug/reports" })
  .use(authPlugin)

  .get("/milestones-by-user/", async ({ params: { slug }, user, query }) => {
    const ws = await requireRelatorio(slug, user.id);
    return findAnaliticoPorUsuario(readParamsDoAnalitico(ws.id, query), readPorUsuario(query.por_usuario));
  })

  .get("/milestones-by-user/:userId/", async ({ params: { slug, userId }, user, query }) => {
    const ws = await requireRelatorio(slug, user.id);
    return findChamadosDoUsuario(
      readParamsDoAnalitico(ws.id, query),
      userId,
      readPagina(query.page),
      readPorPagina(query.per_page)
    );
  })

  .get("/returned/", async ({ params: { slug }, user, query }) => {
    const ws = await requireRelatorio(slug, user.id);
    return findDevolvidos(ws.id, parseFilters(query));
  })

  .get("/weekly-summary/", async ({ params: { slug }, user, query }) => {
    const ws = await requireRelatorio(slug, user.id);
    return findSinteticoSemanal(ws.id, parseFilters(query));
  })

  .get("/balance/", async ({ params: { slug }, user, query }) => {
    const ws = await requireRelatorio(slug, user.id);
    return findBalanco(ws.id, parseFilters(query), readGranularidade(query.granularidade));
  })

  .get("/ticket-log/", async ({ params: { slug }, user, query }) => {
    const ws = await requireRelatorio(slug, user.id);
    return findLogDeChamados(ws.id, {
      filtros: parseFilters(query),
      etapa: readTexto(query.etapa),
      funcao: readTexto(query.funcao),
      usuarioId: readTexto(query.user_id),
      limite: readLimite(query.limit),
    });
  });
