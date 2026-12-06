/**
 * Internal report routes. Any workspace member can report; listing requires
 * `denuncia.read`.
 *
 * The POST does not write an audit entry, publish an event or notify anyone: in an
 * anonymous report any record with a precise timestamp next to the logged-in
 * user would undo the anonymity. The contract test checks that the trail and the
 * API log stay empty after a report.
 */
import { Elysia } from "elysia";
import { authPlugin } from "@middleware/auth";
import { denunciaDao } from "@modules/denuncia/denuncia.dao";
import { createDenunciaService } from "@modules/denuncia/denuncia.service";
import { EProjectAction, requireWorkspaceAction } from "@utils/permission-checks";
import { getWorkspaceOrFail, requireWorkspaceMember } from "@utils/workspace";

const service = createDenunciaService({
  dao: denunciaDao,
  now: () => new Date(),
  timeZone: process.env.TZ_PADRAO ?? "America/Campo_Grande",
});

export const denunciaModule = new Elysia({ prefix: "/workspaces/:slug/denuncias" })
  .use(authPlugin)

  .post("/", async ({ params: { slug }, user, body, set }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const criada = await service.create(
      { workspaceId: ws.id, userId: user.id },
      (body ?? {}) as Record<string, unknown>
    );
    set.status = 201;
    return criada;
  })

  .get("/", async ({ params: { slug }, user, query }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceAction(ws.id, user.id, EProjectAction.DENUNCIA_READ);
    return service.list(ws.id, query as Record<string, unknown>);
  });
