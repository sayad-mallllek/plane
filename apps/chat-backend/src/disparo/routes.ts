/**
 * Bulk messaging routes. Thin: check `chat.disparo` (all of them), call the
 * service and translate `DisparoError` via `instanceof`.
 *
 *   /workspaces/:slug/disparo/mensagens/            registration (multipart: titulo, texto, arquivo)
 *   /workspaces/:slug/disparo/previa/               how many receive with the filters
 *   /workspaces/:slug/disparo/mensagens/:id/enviar/ enqueue (the worker sends)
 *   /workspaces/:slug/disparo/mensagens/:id/status/ image on the WhatsApp Status
 *   /workspaces/:slug/disparo/execucoes/            history and detail per phone
 *   /workspaces/:slug/disparo/fila-zapi/            Z-API outbound queue
 *   /workspaces/:slug/disparo/config/               messages per minute
 *
 * Full paths (no prefix with :slug) because of the same Elysia 1.4
 * bug described in config-routes.ts.
 */

import { Elysia } from "elysia";
import { DisparoError } from "@/disparo/erros";
import { requireDisparo } from "@/disparo/permissao";
import {
  cancelEnvio,
  createMensagem,
  deleteMensagem,
  readConfig,
  readExecucaoDetalhe,
  readExecucoes,
  readFilaZapi,
  readMensagens,
  readPrevia,
  saveRitmo,
  sendMensagem,
  sendStatus,
  updateMensagem,
} from "@/disparo/service";

type Set = { status?: number | string };

/** `okStatus` omitted: the Elysia 200 applies. */
async function respond<T>(set: Set, fn: () => Promise<T>, okStatus?: number) {
  try {
    const body = await fn();
    if (okStatus) set.status = okStatus;
    return body;
  } catch (e) {
    if (!(e instanceof DisparoError)) throw e;
    set.status = e.status;
    return { detail: e.message, ...(e.errors.length ? { errors: e.errors } : {}) };
  }
}

const BASE = "/workspaces/:slug/disparo";

export const disparoModule = new Elysia()
  // ── Mensagens ──
  .get(`${BASE}/mensagens/`, ({ params: { slug }, headers, set }) =>
    respond(set, async () => {
      await requireDisparo(slug, headers);
      return readMensagens(slug);
    })
  )
  .post(`${BASE}/mensagens/`, ({ params: { slug }, headers, body, set }) =>
    respond(set, async () => createMensagem(slug, await requireDisparo(slug, headers), body), 201)
  )
  .patch(`${BASE}/mensagens/:id/`, ({ params: { slug, id }, headers, body, set }) =>
    respond(set, async () => {
      await requireDisparo(slug, headers);
      return updateMensagem(slug, id, body);
    })
  )
  .delete(`${BASE}/mensagens/:id/`, ({ params: { slug, id }, headers, set }) =>
    respond(
      set,
      async () => {
        await requireDisparo(slug, headers);
        await deleteMensagem(slug, id);
        return null;
      },
      204
    )
  )

  // ── Preview and send ──
  .post(`${BASE}/previa/`, ({ params: { slug }, headers, body, set }) =>
    respond(set, async () => {
      await requireDisparo(slug, headers);
      return readPrevia(slug, body);
    })
  )
  .post(`${BASE}/mensagens/:id/enviar/`, ({ params: { slug, id }, headers, body, set }) =>
    respond(set, async () => sendMensagem(slug, id, await requireDisparo(slug, headers), body, headers), 201)
  )
  .post(`${BASE}/mensagens/:id/status/`, ({ params: { slug, id }, headers, set }) =>
    respond(set, async () => sendStatus(slug, id, await requireDisparo(slug, headers), headers))
  )

  // ── History ──
  .get(`${BASE}/execucoes/`, ({ params: { slug }, headers, query, set }) =>
    respond(set, async () => {
      await requireDisparo(slug, headers);
      return readExecucoes(slug, query);
    })
  )
  .get(`${BASE}/execucoes/:id/`, ({ params: { slug, id }, headers, query, set }) =>
    respond(set, async () => {
      await requireDisparo(slug, headers);
      return readExecucaoDetalhe(slug, id, query);
    })
  )
  .post(`${BASE}/execucoes/:id/cancelar/`, ({ params: { slug, id }, headers, set }) =>
    respond(set, async () => cancelEnvio(slug, id, await requireDisparo(slug, headers), headers))
  )

  // ── Z-API queue and configuration ──
  .get(`${BASE}/fila-zapi/`, ({ params: { slug }, headers, set }) =>
    respond(set, async () => {
      await requireDisparo(slug, headers);
      return readFilaZapi(slug);
    })
  )
  .get(`${BASE}/config/`, ({ params: { slug }, headers, set }) =>
    respond(set, async () => {
      await requireDisparo(slug, headers);
      return readConfig(slug);
    })
  )
  .put(`${BASE}/config/`, ({ params: { slug }, headers, body, set }) =>
    respond(set, async () => saveRitmo(slug, await requireDisparo(slug, headers), body))
  );
