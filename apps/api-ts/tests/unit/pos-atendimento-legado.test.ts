/**
 * SAC after-service import: translation of the MySQL row, conversion of the
 * `pos-N` comment (without MySQL, null expectation), choice of the destination (issue or
 * visit) and the tie-break for an issue with more than one after-service entry. Pure; no database.
 */
import { describe, expect, it } from "bun:test";
import {
  keepOnePorAlvo,
  mapComentarioPos,
  mapLinhaDoSac,
  resolveAlvoDoSac,
} from "@modules/pos-atendimento/pos-atendimento.legado";

const DATA = new Date("2018-11-30T20:22:44Z");

const linha = (over: Record<string, unknown> = {}) => ({
  posatendimento_id: 11839,
  posatendimento_chamados_id: 28904,
  posatendimento_usuarios_id: 12,
  posatendimento_data: DATA,
  posatendimento_tipo: 6,
  posatendimento_observacao: "  Cliente   atendido.\r\nTudo certo. ",
  posatendimento_solucao: 4,
  posatendimento_satisfacao: 3,
  posatendimento_verificado: 1,
  posatendimento_usuarios_id_qualidade: 40,
  pos_atendimento_observacao_qualidade: "Ok",
  ...over,
});

describe("MySQL row", () => {
  it("translates the codes and keeps the contact date", () => {
    expect(mapLinhaDoSac(linha())).toEqual({
      legacyId: 11839,
      expectativa: 4,
      classificacao: 3,
      meioContato: 6,
      observacao: "Cliente atendido.\nTudo certo.",
      recordedAt: DATA,
      verifiedAt: DATA,
      verificationComment: "Ok",
      legacyRecordedBy: 12,
      legacyVerifiedBy: 40,
    });
  });

  it("a legacy zero becomes null and unverified stays without a date", () => {
    const r = mapLinhaDoSac(
      linha({
        posatendimento_tipo: 0,
        posatendimento_solucao: 0,
        posatendimento_satisfacao: 0,
        posatendimento_verificado: 0,
        posatendimento_usuarios_id_qualidade: null,
        pos_atendimento_observacao_qualidade: "",
      })
    );
    expect(r).toMatchObject({
      expectativa: null,
      classificacao: null,
      meioContato: null,
      verifiedAt: null,
      verificationComment: null,
      legacyVerifiedBy: null,
    });
  });
});

describe("pos-N comment (without MySQL)", () => {
  const comentario = (over: Record<string, unknown> = {}) => ({
    issueId: "issue-1",
    externalId: "pos-321",
    actorId: "user-1",
    createdAt: DATA,
    commentStripped: "Pós-atendimento — solução: sim, satisfação: 2\nLigou e confirmou.\nQualidade: Conferido",
    commentJson: { metadata: { origem: "posatendimento", tipo: 1, solucao: true, satisfacao: 2, verificado: true } },
    ...over,
  });

  it("recovers classification, medium, note and verification; the expectation was lost", () => {
    expect(mapComentarioPos(comentario())).toEqual({
      legacyId: 321,
      issueId: "issue-1",
      expectativa: null,
      classificacao: 2,
      meioContato: 1,
      observacao: "Ligou e confirmou.",
      recordedById: "user-1",
      recordedAt: DATA,
      verifiedAt: DATA,
      verificationComment: "Conferido",
    });
  });

  it("unverified and without a score", () => {
    const r = mapComentarioPos(
      comentario({
        commentStripped: "Pós-atendimento — solução: não, satisfação: -",
        commentJson: { metadata: { tipo: 0, satisfacao: 0, verificado: false } },
      })
    );
    expect(r).toMatchObject({
      classificacao: null,
      meioContato: null,
      observacao: "",
      verifiedAt: null,
      verificationComment: null,
    });
  });

  it("an id outside the pattern is discarded", () => {
    expect(mapComentarioPos(comentario({ externalId: "pos-x" }))).toBeNull();
  });
});

describe("legacy after-service destination", () => {
  const chamados = new Map([
    [28904, "issue-a"],
    [100, "issue-b"],
  ]);
  const visitas = new Map([[28904, "visit-a"]]);

  it("a visit issue with after-service done through the visit goes to the visit", () => {
    expect(resolveAlvoDoSac(28904, { chamados, visitas })).toEqual({ visitId: "visit-a" });
  });

  it("the others go to the issue", () => {
    expect(resolveAlvoDoSac(100, { chamados, visitas })).toEqual({ issueId: "issue-b" });
  });

  it("without a migrated issue there is no destination", () => {
    expect(resolveAlvoDoSac(5, { chamados, visitas })).toBeNull();
  });
});

describe("an issue with more than one after-service entry in the legacy", () => {
  it("the most recent stays; the others are reported", () => {
    const { mantidos, descartados } = keepOnePorAlvo([
      { legacyId: 1, alvo: "i1" },
      { legacyId: 3, alvo: "i1" },
      { legacyId: 2, alvo: "i2" },
    ]);
    expect(mantidos.map((m) => m.legacyId)).toEqual([3, 2]);
    expect(descartados.map((m) => m.legacyId)).toEqual([1]);
  });
});
