/**
 * Service for the TV panel API keys: creation (the value appears once),
 * revocation, listing and the authentication of each panel request.
 *
 * The comparison is by HASH, never by value: the database does not store the key. A key
 * error is always the same, `ChaveDePainelInvalidaError`; saying "it exists, but
 * it is revoked" would help whoever is trying to guess.
 *
 * Injected dependencies (DAO, audit, clock, limiter) so the unit test
 * runs without a database.
 */

import { AUDIT_ACTIONS, type AuditInput } from "@utils/audit";
import type { ChaveDao, ChaveGravada } from "@modules/painel-tv/chaves/chave.dao";
import {
  generateChave,
  hashChave,
  isEscopoLiberado,
  parseChaveInput,
  readUltimos4,
  type PainelDaChave,
} from "@modules/painel-tv/chaves/chave";
import {
  ChaveDePainelInvalidaError,
  ChaveDePainelNaoEncontradaError,
  MuitasRequisicoesDoPainelError,
  PainelNaoLiberadoError,
  ValidacaoDaChaveError,
} from "@modules/painel-tv/chaves/chave.errors";

export const ENTIDADE_AUDITADA = "panel_key";

/** Generous limit: the TV reloads every minute and on every ticket change. */
const LIMITE_POR_MINUTO = 120;

export type ChaveDeps = {
  dao: ChaveDao;
  audit: (input: AuditInput) => Promise<void>;
  now: () => Date;
  rateLimit: (chave: string, maximo: number, janelaMs: number) => boolean;
};

export type ChaveContexto = {
  workspaceId: string;
  slug: string;
  userId: string;
  headers?: Record<string, string | undefined>;
};

export type PedidoDoPainel = {
  valor: string | null;
  /** `null` only for the page "who am I", which has not chosen a panel yet. */
  painel: PainelDaChave | null;
  workspaceId: string;
  ip: string;
};

export type ChaveAutenticada = { id: string; workspaceId: string; name: string; scopes: string[] };

export function serializeChave(chave: ChaveGravada) {
  return {
    id: chave.id,
    name: chave.name,
    scopes: chave.scopes,
    is_active: chave.isActive,
    last_four: chave.lastFour,
    last_used_at: chave.lastUsedAt?.toISOString() ?? null,
    created_at: chave.createdAt.toISOString(),
    created_by_id: chave.createdById,
    revoked_at: chave.revokedAt?.toISOString() ?? null,
  };
}

export function createChaveService({ dao, audit, now, rateLimit }: ChaveDeps) {
  const registrar = (ctx: ChaveContexto, chave: ChaveGravada, action: string) =>
    audit({
      workspaceId: ctx.workspaceId,
      entity: ENTIDADE_AUDITADA,
      entityId: chave.id,
      action,
      actor: { id: ctx.userId },
      headers: ctx.headers,
      metadata: { name: chave.name, scopes: chave.scopes },
    });

  return {
    async list(ctx: ChaveContexto) {
      const chaves = await dao.findChaves(ctx.workspaceId);
      return { results: chaves.map(serializeChave) };
    },

    /** The plain value leaves here and never again: only the hash is stored. */
    async create(ctx: ChaveContexto, body: Record<string, unknown>) {
      const { data, erros } = parseChaveInput(body);
      if (erros.length) throw new ValidacaoDaChaveError(erros);
      const valor = generateChave();
      const chave = await dao.createChave({
        workspaceId: ctx.workspaceId,
        name: data.name,
        keyHash: hashChave(valor),
        lastFour: readUltimos4(valor),
        scopes: data.scopes,
        createdById: ctx.userId,
      });
      await registrar(ctx, chave, AUDIT_ACTIONS.CREATE);
      return { ...serializeChave(chave), key: valor };
    },

    async revoke(ctx: ChaveContexto, id: string) {
      const chave = await dao.findChave(ctx.workspaceId, id);
      if (!chave) throw new ChaveDePainelNaoEncontradaError();
      const revogada = await dao.revokeChave(id, { isActive: false, revokedAt: now(), revokedById: ctx.userId });
      await registrar(ctx, revogada, AUDIT_ACTIONS.DELETE);
      return serializeChave(revogada);
    },

    /** Entry point of every panel route. Returns the key or refuses. */
    async authenticate({ valor, painel, workspaceId, ip }: PedidoDoPainel): Promise<ChaveAutenticada> {
      if (!valor) throw new ChaveDePainelInvalidaError();
      // IP limit first: a burst of wrong keys cannot cost a trip
      // to the database per attempt.
      if (!rateLimit(`painel-ip:${ip}`, LIMITE_POR_MINUTO, 60_000)) throw new MuitasRequisicoesDoPainelError();

      const chave = await dao.findPorHash(hashChave(valor));
      if (!chave || !chave.isActive || chave.workspaceId !== workspaceId) throw new ChaveDePainelInvalidaError();
      if (!rateLimit(`painel-chave:${chave.id}`, LIMITE_POR_MINUTO, 60_000)) throw new MuitasRequisicoesDoPainelError();
      if (painel && !isEscopoLiberado(chave.scopes, painel)) throw new PainelNaoLiberadoError();

      void dao.touchChave(chave.id, now());
      return { id: chave.id, workspaceId: chave.workspaceId, name: chave.name, scopes: chave.scopes };
    },
  };
}

export type ChaveService = ReturnType<typeof createChaveService>;
