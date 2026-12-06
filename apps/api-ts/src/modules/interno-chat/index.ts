/**
 * Internal routes the chat bot calls (no logged-in user): ombudsman,
 * résumé and change of the manager's email. SERVICE authentication via the
 * `X-Service-Token` header (`CHAT_SERVICE_TOKEN`); without the token configured
 * the routes answer 503.
 *
 * They live OUTSIDE `/api/v1`: the `authPlugin` there is global and would require a user.
 * The public proxy rewrites `/api/*` to `/api/v1/*`, so this path is only
 * reached through the internal network (the chat talks directly to `api-ts:8001`).
 */
import { Elysia } from "elysia";
import { curriculoService } from "@modules/curriculo";
import { createResponsavelEmailService, responsavelEmailDao } from "@modules/interno-chat/responsavel-email";
import { ouvidoriaService } from "@modules/ouvidoria";
import { recordAudit } from "@utils/audit";
import { readServiceToken, requireServiceToken } from "@utils/servico-interno";
import { getWorkspaceOrFail } from "@utils/workspace";

const responsavelEmail = createResponsavelEmailService({ dao: responsavelEmailDao, audit: recordAudit });

type Headers = Record<string, string | undefined>;

async function serviceWorkspace(headers: Headers, slug: string) {
  requireServiceToken(headers, readServiceToken());
  return getWorkspaceOrFail(slug);
}

/** Text fields of the multipart body (the file comes separately). */
const readCampos = (body: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(body).filter(([, valor]) => typeof valor === "string"));

export const internoChatModule = new Elysia({ prefix: "/api/internal/chat/workspaces/:slug" })
  .post("/ouvidoria/", async ({ params: { slug }, headers, body, set }) => {
    const ws = await serviceWorkspace(headers, slug);
    set.status = 201;
    return ouvidoriaService.create(ws.id, (body ?? {}) as Record<string, unknown>);
  })

  .post("/curriculos/", async ({ params: { slug }, headers, body, set }) => {
    const ws = await serviceWorkspace(headers, slug);
    const campos = (body ?? {}) as Record<string, unknown>;
    const arquivo = campos.file;
    const pdf = arquivo instanceof Blob ? arquivo : null;
    const nome = arquivo instanceof File ? arquivo.name : "curriculo.pdf";
    const criado = await curriculoService.create(ws.id, readCampos(campos), pdf, nome);
    set.status = 201;
    return criado;
  })

  .post("/responsavel-email/", async ({ params: { slug }, headers, body }) => {
    const ws = await serviceWorkspace(headers, slug);
    return responsavelEmail.update(ws.id, (body ?? {}) as Record<string, unknown>);
  });
