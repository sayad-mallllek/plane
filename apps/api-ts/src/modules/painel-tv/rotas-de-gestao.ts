/**
 * Management of the TV panels in workspace Settings: API keys (create,
 * list, revoke) and the column mapping of each panel.
 *
 * Thin routes: they check `panel.manage` in the action matrix, call the service and
 * translate the typed error by `instanceof`. Creation and revocation go into the
 * audit trail (it is a credential for access to workspace data).
 */

import { Elysia } from "elysia";
import prisma from "@db";
import { authPlugin } from "@middleware/auth";
import { recordAudit } from "@utils/audit";
import { EProjectAction, requireWorkspaceAction } from "@utils/permission-checks";
import { checkRateLimit } from "@utils/rate-limiter";
import { getWorkspaceOrFail } from "@utils/workspace";
import { chaveDao } from "@modules/painel-tv/chaves/chave.dao";
import { PainelError, ValidacaoDasColunasError } from "@modules/painel-tv/chaves/chave.errors";
import { createChaveService, type ChaveContexto } from "@modules/painel-tv/chaves/chave.service";
import {
  COLUNAS_PADRAO,
  parseColunasDoPainel,
  readColunasDoPainel,
  isPainelDoQuadro,
  type PainelDoQuadro,
} from "@modules/painel-tv/quadro/colunas";
import { PainelDesconhecidoError } from "@modules/painel-tv/chaves/chave.errors";

const service = createChaveService({
  dao: chaveDao,
  audit: recordAudit,
  now: () => new Date(),
  rateLimit: checkRateLimit,
});

type Set = { status?: number | string };

async function requireGestao(slug: string, userId: string, headers: unknown): Promise<ChaveContexto> {
  const ws = await getWorkspaceOrFail(slug);
  await requireWorkspaceAction(ws.id, userId, EProjectAction.PANEL_MANAGE);
  return { workspaceId: ws.id, slug, userId, headers: headers as Record<string, string | undefined> };
}

/** A typed error becomes `{detail, errors?}` with its status; anything else is rethrown. */
async function respond<T>(set: Set, executar: () => Promise<T>, okStatus?: number) {
  try {
    const corpo = await executar();
    if (okStatus) set.status = okStatus;
    return corpo;
  } catch (erro) {
    if (!(erro instanceof PainelError)) throw erro;
    set.status = erro.status;
    const errors = (erro as { errors?: { path: string; message: string }[] }).errors;
    return { detail: erro.message, ...(errors?.length ? { errors } : {}) };
  }
}

const requirePainelDoQuadro = (valor: unknown): PainelDoQuadro => {
  if (isPainelDoQuadro(valor)) return valor;
  throw new PainelDesconhecidoError();
};

/** Names of the workspace stages, so the screen can build columns without typing. */
async function findEtapasDoEspaco(workspaceId: string): Promise<string[]> {
  const etapas = await prisma.state.findMany({
    where: { workspaceId, deletedAt: null },
    select: { name: true },
    distinct: ["name"],
    orderBy: { sequence: "asc" },
  });
  return etapas.map((e) => e.name);
}

async function readColunas(workspaceId: string, painel: PainelDoQuadro) {
  const [config, etapas] = await Promise.all([
    chaveDao.findConfig(workspaceId, painel),
    findEtapasDoEspaco(workspaceId),
  ]);
  const columns = readColunasDoPainel(painel, config?.columns ?? null);
  // Identity, not content: `readColunasDoPainel` returns the default ITSELF
  // when there is no valid configuration saved.
  return { painel, columns, is_default: columns === COLUNAS_PADRAO[painel], etapas_do_espaco: etapas };
}

export const painelDeTvModule = new Elysia({ prefix: "/workspaces/:slug/tv-panels" })
  .use(authPlugin)

  .get("/keys/", async ({ params: { slug }, user, set }) =>
    respond(set, async () => service.list(await requireGestao(slug, user.id, undefined)))
  )

  .post("/keys/", async ({ params: { slug }, user, body, headers, set }) =>
    respond(
      set,
      async () => service.create(await requireGestao(slug, user.id, headers), (body ?? {}) as Record<string, unknown>),
      201
    )
  )

  .post("/keys/:id/revoke/", async ({ params: { slug, id }, user, headers, set }) =>
    respond(set, async () => service.revoke(await requireGestao(slug, user.id, headers), id))
  )

  .get("/columns/:painel/", async ({ params: { slug, painel }, user, set }) =>
    respond(set, async () => {
      const ctx = await requireGestao(slug, user.id, undefined);
      return readColunas(ctx.workspaceId, requirePainelDoQuadro(painel));
    })
  )

  .put("/columns/:painel/", async ({ params: { slug, painel }, user, body, set }) =>
    respond(set, async () => {
      const ctx = await requireGestao(slug, user.id, undefined);
      const doPainel = requirePainelDoQuadro(painel);
      const { colunas, erros } = parseColunasDoPainel((body as { columns?: unknown } | null)?.columns);
      if (erros.length) throw new ValidacaoDasColunasError(erros);
      await chaveDao.saveConfig(ctx.workspaceId, doPainel, colunas as never, ctx.userId);
      return readColunas(ctx.workspaceId, doPainel);
    })
  )

  /** Goes back to the default mapping in the code. */
  .delete("/columns/:painel/", async ({ params: { slug, painel }, user, set }) =>
    respond(set, async () => {
      const ctx = await requireGestao(slug, user.id, undefined);
      const doPainel = requirePainelDoQuadro(painel);
      await chaveDao.deleteConfig(ctx.workspaceId, doPainel);
      return readColunas(ctx.workspaceId, doPainel);
    })
  );
