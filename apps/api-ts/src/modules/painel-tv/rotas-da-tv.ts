/**
 * The routes the TV reads: read only, scoped to the workspace, outside the `authPlugin`.
 *
 * Two entry points, in this order:
 *  1. **panel key** (`X-Panel-Key`, or `?key=` because the TV can only open
 *     a URL): opens with no login at all, within the scope recorded on the key;
 *  2. **Plane session**: any active workspace member opens the panel with no
 *     key at all, whatever the role: the panel is the room TV, and what
 *     it shows is already in the ticket screens everyone opens.
 *
 * No key and no session is 401; a session from someone outside the workspace is 403; a key
 * outside its scope is 403. Nothing here writes.
 *
 * Mounted BEFORE `apiApp` in `src/index.ts`: the `authPlugin` there is global and
 * would start requiring a logged-in user on every route registered after it.
 */

import { Elysia } from "elysia";
import { resolveUsuarioOpcional } from "@middleware/auth";
import { clientIp } from "@utils/audit";
import { checkRateLimit } from "@utils/rate-limiter";
import { subscribeRealtime, type RealtimeEvent } from "@utils/realtime";
import { getWorkspaceOrFail, requireWorkspaceMember } from "@utils/workspace";
import { parseFilters } from "@modules/reports/comum/filtros";
import { findPainelDeAtendimento } from "@modules/painel-tv/atendimento/atendimento.service";
import { isPainelDaChave, readChaveDaRequisicao, type PainelDaChave } from "@modules/painel-tv/chaves/chave";
import { chaveDao } from "@modules/painel-tv/chaves/chave.dao";
import { ChaveDePainelInvalidaError, PainelDesconhecidoError } from "@modules/painel-tv/chaves/chave.errors";
import { createChaveService } from "@modules/painel-tv/chaves/chave.service";
import {
  findHistoricoDeBackups,
  findPainelDeBackups,
  readDiasDoPainel,
} from "@modules/painel-tv/backups/backups.service";
import { findMapa } from "@modules/painel-tv/mapa/mapa.service";
import { isPainelDoQuadro } from "@modules/painel-tv/quadro/colunas";
import { findQuadro } from "@modules/painel-tv/quadro/quadro.service";
import { recordAudit } from "@utils/audit";

const service = createChaveService({
  dao: chaveDao,
  audit: recordAudit,
  now: () => new Date(),
  rateLimit: checkRateLimit,
});

type Cabecalhos = Record<string, string | undefined>;
type Consulta = Record<string, unknown>;

type Contexto = {
  params: Record<string, string>;
  headers: Cabecalhos;
  query: Consulta;
  request: Request;
};

type Acesso = { workspaceId: string; slug: string; nome: string; via: "chave" | "sessao"; chave: string | null };

/**
 * Who is asking for the panel: the key, or the session of whoever is logged in. The order
 * matters: the TV sends the key on every request and has no session at all.
 */
async function requirePainel(ctx: Contexto, painel: PainelDaChave | null): Promise<Acesso> {
  const ws = await getWorkspaceOrFail(ctx.params.slug!);
  const valor = readChaveDaRequisicao(ctx.headers, ctx.query);

  if (valor) {
    const chave = await service.authenticate({
      valor,
      painel,
      workspaceId: ws.id,
      ip: clientIp(ctx.headers) ?? "desconhecido",
    });
    return { workspaceId: ws.id, slug: ws.slug, nome: ws.name, via: "chave", chave: chave.name };
  }

  const user = await resolveUsuarioOpcional(ctx.headers, ctx.request);
  if (!user) throw new ChaveDePainelInvalidaError();
  await requireWorkspaceMember(ws.id, user.id);
  return { workspaceId: ws.id, slug: ws.slug, nome: ws.name, via: "sessao", chave: null };
}

const requireQuadro = (valor: unknown) => {
  if (isPainelDoQuadro(valor)) return valor;
  throw new PainelDesconhecidoError();
};

/** SSE with the same entry point as the other routes: key or session. */
function streamDoPainel(workspaceId: string, request: Request): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const enviar = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // connection already closed: the cleanup below handles the rest
        }
      };
      enviar(`: connected ${Date.now()}\n\n`);
      enviar(`retry: 5000\n\n`);

      const cancelar = subscribeRealtime(workspaceId, (evento: RealtimeEvent) => {
        // The panel only reloads because of a ticket or a request; sending the
        // rest would make the TV redo the queries on every comment.
        if (evento.entity !== "issue" && evento.entity !== "intake") return;
        enviar(`data: ${JSON.stringify({ entity: evento.entity, action: evento.action, ts: evento.ts })}\n\n`);
      });
      const batida = setInterval(() => enviar(`: ping\n\n`), 25_000);

      const limpar = () => {
        clearInterval(batida);
        cancelar();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      request.signal.addEventListener("abort", limpar);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export const painelDaTvModule = new Elysia({ prefix: "/api/v1/tv/:slug" })
  // Who this panel is: the workspace name and what the key opens. It is what the page
  // calls on load, before knowing which panel to show.
  .get("/me/", async (ctx) => {
    const acesso = await requirePainel(ctx as Contexto, null);
    return {
      workspace: { slug: acesso.slug, name: acesso.nome },
      via: acesso.via,
      chave: acesso.chave,
    };
  })

  .get("/quadro/:painel/", async (ctx) => {
    const painel = requireQuadro((ctx as Contexto).params.painel);
    const acesso = await requirePainel(ctx as Contexto, painel);
    return findQuadro(acesso.workspaceId, painel, parseFilters((ctx as Contexto).query));
  })

  .get("/atendimento/", async (ctx) => {
    const acesso = await requirePainel(ctx as Contexto, "atendimento");
    return findPainelDeAtendimento(acesso.slug);
  })

  .get("/mapa/", async (ctx) => {
    const acesso = await requirePainel(ctx as Contexto, "mapa");
    return findMapa(acesso.workspaceId);
  })

  .get("/backups/", async (ctx) => {
    const { query } = ctx as Contexto;
    const acesso = await requirePainel(ctx as Contexto, "backups");
    return findPainelDeBackups(acesso.workspaceId, {
      uf: typeof query.uf === "string" ? query.uf : null,
      dias: readDiasDoPainel(query.dias),
    });
  })

  // Detail of the interactive panel: the history of ONE entity × system. Same
  // entry point as the panel (the same key opens both), read only.
  .get("/backups/historico/", async (ctx) => {
    const { query } = ctx as Contexto;
    const acesso = await requirePainel(ctx as Contexto, "backups");
    return findHistoricoDeBackups(acesso.workspaceId, {
      entidade: query.entidade,
      sistema: query.sistema,
      dias: query.dias,
    });
  })

  .get("/stream/", async (ctx) => {
    const acesso = await requirePainel(ctx as Contexto, null);
    return streamDoPainel(acesso.workspaceId, (ctx as Contexto).request);
  });

/** Panels the page knows (the `/quadro/:painel/` route only accepts these two). */
export const isPainelConhecido = isPainelDaChave;
