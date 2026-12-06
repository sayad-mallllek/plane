/**
 * Quality wiki suggestions when opening a request through service. The source
 * is the "Quality AI" service (`IA_DA_QUALITY_URL`), not Plane's pages.
 *
 * `GET  /workspaces/:slug/wiki/sugestoes/?q=<texto>&project_id=<opcional>`
 *   Up to 5 pages similar to the problem: `{ id, name, trecho, url, sistema }`,
 *   those of the chosen system first. Service down: `[]`.
 * `POST /workspaces/:slug/wiki/sugestoes/resolver/` `{ texto, paginas: [ids] }`
 *   `{ sugestao, paginas_consultadas }` answered by the Quality AI, or
 *   `{ sugestao: null, motivo }`.
 *
 * Who can: any workspace member with `intake.create` (the same one who opens the
 * request).
 */
import { Elysia } from "elysia";
import { authPlugin } from "@middleware/auth";
import { findSugestoesDaWiki, resolveSugestaoDaWiki } from "@modules/wiki-sugestoes/wiki-sugestoes.service";
import { readPedidoDeResolucao } from "@modules/wiki-sugestoes/wiki-sugestoes.rules";
import { EProjectAction, requireWorkspaceAction } from "@utils/permission-checks";
import { getWorkspaceOrFail } from "@utils/workspace";

const readParametro = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

export const wikiSugestoesModule = new Elysia({ prefix: "/workspaces/:slug/wiki/sugestoes" })
  .use(authPlugin)
  .get(
    "/",
    async ({ params: { slug }, query, user }) => {
      const ws = await getWorkspaceOrFail(slug);
      await requireWorkspaceAction(ws.id, user.id, EProjectAction.INTAKE_CREATE);
      return findSugestoesDaWiki({
        espaco: ws,
        texto: readParametro(query.q),
        projectId: readParametro(query.project_id),
      });
    },
    { detail: { tags: ["Wiki"], summary: "Quality wiki pages similar to the described problem" } }
  )
  .post(
    "/resolver/",
    async ({ params: { slug }, body, user, headers }) => {
      const ws = await getWorkspaceOrFail(slug);
      await requireWorkspaceAction(ws.id, user.id, EProjectAction.INTAKE_CREATE);
      return resolveSugestaoDaWiki({ espaco: ws, user, headers, pedido: readPedidoDeResolucao(body) });
    },
    { detail: { tags: ["Wiki"], summary: "What to do about the problem, answered by the Quality AI" } }
  );
