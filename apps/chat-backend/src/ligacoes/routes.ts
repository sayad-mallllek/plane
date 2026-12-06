/**
 * FreePBX call routes. Thin: authenticate, check the matrix action,
 * call the service and translate `LigacaoError` via `instanceof`.
 *
 *   PBX (service token)      POST /workspaces/:slug/telefonia/ligacoes/
 *   chat.configurar          /workspaces/:slug/config/telefonia/...
 *   chat.atender             /workspaces/:slug/ligacoes/:id/...  and the customer history
 *   chat.relatorios          GET /workspaces/:slug/reports/ligacoes/
 *
 * Full paths (no prefix with :slug) because of the same Elysia 1.4
 * bug described in config-routes.ts.
 */

import { Elysia } from "elysia";
import { resolveAttendant, type PlaneUser } from "@/auth";
import { LigacaoError, NaoAutenticadoError, SemPermissaoError } from "@/ligacoes/errors";
import {
  assumeLigacao,
  concludeLigacao,
  linkChamado,
  readHistoricoDoCliente,
  readLigacaoDetalhe,
  readRelatorioDeLigacoes,
  registerLigacao,
} from "@/ligacoes/ligacoes.service";
import {
  generateTelefoniaToken,
  readTelefoniaConfig,
  revokeTelefoniaToken,
  saveRamais,
} from "@/ligacoes/telefonia-config.service";
import { CHAT_ACTION, hasChatAction, type ChatAction } from "@/permissoes";

type Headers = Record<string, string | undefined>;
type Set = { status?: number | string };

async function requireAction(slug: string, headers: Headers, action: ChatAction): Promise<PlaneUser> {
  const user = await resolveAttendant(headers);
  if (!user) throw new NaoAutenticadoError();
  if (!(await hasChatAction(slug, user.id, action))) throw new SemPermissaoError();
  return user;
}

/** `okStatus` omitted: whatever the handler set applies (or the Elysia 200). */
async function respond<T>(set: Set, fn: () => Promise<T>, okStatus?: number) {
  try {
    const body = await fn();
    if (okStatus) set.status = okStatus;
    return body;
  } catch (e) {
    if (!(e instanceof LigacaoError)) throw e;
    set.status = e.status;
    return { detail: e.message, ...(e.errors.length ? { errors: e.errors } : {}) };
  }
}

const MAX_DIAS = 365;
const readDays = (raw: unknown) => Math.min(MAX_DIAS, Math.max(1, Number(raw) || 30));

export const ligacoesModule = new Elysia()
  // ── PBX input ──
  .post("/workspaces/:slug/telefonia/ligacoes/", ({ params: { slug }, headers, body, set }) =>
    respond(set, async () => {
      const registro = await registerLigacao(slug, headers, body);
      set.status = registro.status;
      return registro.body;
    })
  )

  // ── Configuration (chat.configurar) ──
  .get("/workspaces/:slug/config/telefonia/", ({ params: { slug }, headers, set }) =>
    respond(set, async () => {
      await requireAction(slug, headers, CHAT_ACTION.CONFIGURAR);
      return readTelefoniaConfig(slug);
    })
  )
  .post("/workspaces/:slug/config/telefonia/token/", ({ params: { slug }, headers, set }) =>
    respond(
      set,
      async () => {
        const user = await requireAction(slug, headers, CHAT_ACTION.CONFIGURAR);
        return generateTelefoniaToken(slug, user.id);
      },
      201
    )
  )
  .delete("/workspaces/:slug/config/telefonia/token/", ({ params: { slug }, headers, set }) =>
    respond(set, async () => {
      const user = await requireAction(slug, headers, CHAT_ACTION.CONFIGURAR);
      return revokeTelefoniaToken(slug, user.id);
    })
  )
  .put("/workspaces/:slug/config/telefonia/ramais/", ({ params: { slug }, headers, body, set }) =>
    respond(set, async () => {
      await requireAction(slug, headers, CHAT_ACTION.CONFIGURAR);
      return saveRamais(slug, body);
    })
  )

  // ── Atendente (chat.atender) ──
  .get("/workspaces/:slug/ligacoes/:id/", ({ params: { slug, id }, headers, set }) =>
    respond(set, async () => readLigacaoDetalhe(slug, id, await requireAction(slug, headers, CHAT_ACTION.ATENDER)))
  )
  .post("/workspaces/:slug/ligacoes/:id/assumir/", ({ params: { slug, id }, headers, set }) =>
    respond(set, async () => assumeLigacao(slug, id, await requireAction(slug, headers, CHAT_ACTION.ATENDER)))
  )
  .post("/workspaces/:slug/ligacoes/:id/concluir/", ({ params: { slug, id }, headers, body, set }) =>
    respond(set, async () => concludeLigacao(slug, id, await requireAction(slug, headers, CHAT_ACTION.ATENDER), body))
  )
  .post("/workspaces/:slug/ligacoes/:id/chamado/", ({ params: { slug, id }, headers, body, set }) =>
    respond(set, async () => linkChamado(slug, id, await requireAction(slug, headers, CHAT_ACTION.ATENDER), body))
  )
  .get("/workspaces/:slug/sessions/:id/historico-do-cliente/", ({ params: { slug, id }, headers, set }) =>
    respond(set, async () => {
      await requireAction(slug, headers, CHAT_ACTION.ATENDER);
      return readHistoricoDoCliente(slug, id);
    })
  )

  // ── Report (chat.relatorios) ──
  .get("/workspaces/:slug/reports/ligacoes/", ({ params: { slug }, query, headers, set }) =>
    respond(set, async () => {
      await requireAction(slug, headers, CHAT_ACTION.RELATORIOS);
      return readRelatorioDeLigacoes(slug, readDays((query as Record<string, unknown>)?.days));
    })
  );
