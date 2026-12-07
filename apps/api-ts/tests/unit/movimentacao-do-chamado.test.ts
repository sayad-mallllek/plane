/**
 * Mandatory comment before changing the issue stage: the pure rule and the
 * service that applies it. The obligation is the `issue.require_comment_to_move`
 * action of the effective role (flagged = must comment). Mocked DAO, no database.
 */
import { describe, expect, it } from "bun:test";
import {
  MENSAGEM_COMENTE_ANTES_DE_MOVER,
  isComentarioExigido,
  isMovimentacaoLiberada,
  type MarcosDaMovimentacao,
} from "@modules/issue/movimentacao.rules";
import { createMovimentacaoService } from "@modules/issue/movimentacao.service";
import { EProjectAction, type EffectiveRole } from "@utils/permissions";

const CRIADO = new Date("2026-10-01T10:00:00.000Z");
const MOVIDO = new Date("2026-10-02T10:00:00.000Z");

const funcao = (permissions: string[]): EffectiveRole => ({ id: "f1", key: "member", level: 15, permissions });
const OBRIGADA = funcao(["issue.view", EProjectAction.ISSUE_REQUIRE_COMMENT_TO_MOVE]);
const DISPENSADA = funcao(["issue.view"]);

const marcos = (parcial: Partial<MarcosDaMovimentacao>): MarcosDaMovimentacao => ({
  criadoEm: CRIADO,
  ultimaMudancaDeEtapaEm: null,
  ultimoComentarioDoUsuarioEm: null,
  ...parcial,
});

describe("isMovimentacaoLiberada", () => {
  it("with no comment at all, does not move", () => {
    expect(isMovimentacaoLiberada(marcos({}))).toBe(false);
  });

  it("never changed stage: a comment made after creation counts", () => {
    expect(isMovimentacaoLiberada(marcos({ ultimoComentarioDoUsuarioEm: new Date("2026-10-01T11:00:00Z") }))).toBe(
      true
    );
  });

  it("a comment before creation does not count", () => {
    expect(isMovimentacaoLiberada(marcos({ ultimoComentarioDoUsuarioEm: new Date("2026-10-01T09:00:00Z") }))).toBe(
      false
    );
  });

  it("a comment after the last stage change allows", () => {
    const m = marcos({ ultimaMudancaDeEtapaEm: MOVIDO, ultimoComentarioDoUsuarioEm: new Date("2026-10-02T10:00:01Z") });
    expect(isMovimentacaoLiberada(m)).toBe(true);
  });

  it("a comment from before the last stage change does not allow the next one", () => {
    const m = marcos({ ultimaMudancaDeEtapaEm: MOVIDO, ultimoComentarioDoUsuarioEm: new Date("2026-10-01T12:00:00Z") });
    expect(isMovimentacaoLiberada(m)).toBe(false);
  });

  it("a comment at the same instant as the change does not allow the next one", () => {
    const m = marcos({ ultimaMudancaDeEtapaEm: MOVIDO, ultimoComentarioDoUsuarioEm: MOVIDO });
    expect(isMovimentacaoLiberada(m)).toBe(false);
  });
});

describe("isComentarioExigido", () => {
  it("applies to the logged-in person whose role has the obligation flagged", () => {
    expect(isComentarioExigido({ credencial: "sessao", role: OBRIGADA })).toBe(true);
  });

  it("does not apply when the role lacks the obligation", () => {
    expect(isComentarioExigido({ credencial: "sessao", role: DISPENSADA })).toBe(false);
  });

  it("does not apply to a script or integration with an API key, even with the obligation", () => {
    expect(isComentarioExigido({ credencial: "chave-de-api", role: OBRIGADA })).toBe(false);
  });
});

describe("requireComentarioAntesDeMover", () => {
  const makeService = (porChamado: Record<string, MarcosDaMovimentacao | null>) => {
    const consultados: string[] = [];
    const service = createMovimentacaoService({
      findMarcos: async (issueId) => {
        consultados.push(issueId);
        return porChamado[issueId] ?? null;
      },
    });
    return { service, consultados };
  };

  const comentado = marcos({ ultimoComentarioDoUsuarioEm: new Date("2026-10-01T11:00:00Z") });
  const semComentario = marcos({});

  it("rejects with the error on the stage field", async () => {
    const { service } = makeService({ c1: semComentario });
    const erro = await service
      .requireComentarioAntesDeMover({ issueIds: ["c1"], userId: "u1", credencial: "sessao", role: OBRIGADA })
      .catch((e) => e);
    expect(erro).toMatchObject({ status: 400, path: "state_id", message: MENSAGEM_COMENTE_ANTES_DE_MOVER });
  });

  it("allows whoever commented", async () => {
    const { service } = makeService({ c1: comentado });
    await service.requireComentarioAntesDeMover({
      issueIds: ["c1"],
      userId: "u1",
      credencial: "sessao",
      role: OBRIGADA,
    });
  });

  it("in a batch, one issue without a comment rejects the whole batch", async () => {
    const { service } = makeService({ c1: comentado, c2: semComentario });
    const erro = await service
      .requireComentarioAntesDeMover({ issueIds: ["c1", "c2"], userId: "u1", credencial: "sessao", role: OBRIGADA })
      .catch((e) => e);
    expect(erro).toMatchObject({ status: 400, path: "state_id" });
  });

  it("an API key does not even query the database", async () => {
    const { service, consultados } = makeService({ c1: semComentario });
    await service.requireComentarioAntesDeMover({
      issueIds: ["c1"],
      userId: "u1",
      credencial: "chave-de-api",
      role: OBRIGADA,
    });
    expect(consultados).toEqual([]);
  });

  it("a role without the obligation moves without a comment and does not even query the database", async () => {
    const { service, consultados } = makeService({ c1: semComentario });
    await service.requireComentarioAntesDeMover({
      issueIds: ["c1"],
      userId: "u1",
      credencial: "sessao",
      role: DISPENSADA,
    });
    expect(consultados).toEqual([]);
  });

  it("with no issue to move, queries nothing", async () => {
    const { service, consultados } = makeService({});
    await service.requireComentarioAntesDeMover({ issueIds: [], userId: "u1", credencial: "sessao", role: OBRIGADA });
    expect(consultados).toEqual([]);
  });
});
