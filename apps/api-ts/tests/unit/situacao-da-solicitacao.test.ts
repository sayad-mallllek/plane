/**
 * Tabs of the global Requests (23/11/2026). An accepted one (1) with the ticket in a
 * completed stage waits for support to say whether the client was served: it stays
 * in "Pendente", with the Concluído label (`readSituacao`), until it becomes served
 * (3, "Concluído" tab) or goes back to triage (Não atendido). "Aceito" keeps
 * only what is still in progress. "Todos" does not filter.
 */
import { describe, expect, it } from "bun:test";
import {
  FILTRO_RESOLVIDA_NAO_VISTA,
  SITUACAO_CONCLUIDA,
  buildFiltroDaSituacao,
  isResolvidaNaoVista,
  readSituacao,
} from "@utils/situacao-da-solicitacao";

const CHAMADO_CONCLUIDO = { issue: { state: { group: "completed" } } };

describe("readSituacao", () => {
  it("served is completed", () => {
    expect(readSituacao(3, "completed")).toBe(SITUACAO_CONCLUIDA);
  });

  it("accepted with the ticket completed is completed", () => {
    expect(readSituacao(1, "completed")).toBe(SITUACAO_CONCLUIDA);
  });

  it("accepted with the ticket in progress stays accepted", () => {
    expect(readSituacao(1, "started")).toBe("1");
    expect(readSituacao(1, null)).toBe("1");
  });

  it("the others keep their own status", () => {
    expect(readSituacao(-2, "triage")).toBe("-2");
    expect(readSituacao(-1, "completed")).toBe("-1");
    expect(readSituacao(2, "completed")).toBe("2");
  });
});

describe("buildFiltroDaSituacao", () => {
  it("concluido is only the served one", () => {
    expect(buildFiltroDaSituacao(["concluido"])).toEqual({ OR: [{ status: 3 }] });
  });

  it("-2 joins pending ones and accepted ones with a completed ticket, awaiting support", () => {
    expect(buildFiltroDaSituacao(["-2"])).toEqual({
      OR: [{ OR: [{ status: -2 }, { status: 1, ...CHAMADO_CONCLUIDO }] }],
    });
  });

  it("1 leaves out accepted ones with a completed ticket", () => {
    expect(buildFiltroDaSituacao(["1"])).toEqual({ OR: [{ status: 1, NOT: CHAMADO_CONCLUIDO }] });
  });

  // Prisma reads `OR: [{}]` as "none": todos must come out without the OR.
  it("todos does not filter, even alongside another value", () => {
    expect(buildFiltroDaSituacao(["todos"])).toEqual({});
    expect(buildFiltroDaSituacao(["-2", "todos"])).toEqual({});
  });

  it("the other statuses filter by number", () => {
    expect(buildFiltroDaSituacao(["0", "-1"])).toEqual({ OR: [{ status: 0 }, { status: -1 }] });
  });

  it("a value that is neither a status nor a known tab is ignored", () => {
    expect(buildFiltroDaSituacao(["abc", "-1"])).toEqual({ OR: [{ status: -1 }] });
  });
});

// The menu number keeps counting the resolved one, awaiting support or already served.
describe("FILTRO_RESOLVIDA_NAO_VISTA", () => {
  it("served or accepted with a completed ticket, without the opener's seen mark", () => {
    expect(FILTRO_RESOLVIDA_NAO_VISTA).toEqual({
      AND: [{ OR: [{ status: 3 }, { status: 1, ...CHAMADO_CONCLUIDO }] }, { vistoPeloSolicitanteEm: null }],
    });
  });
});

// The Request/Triage menu number: resolved ones the opener has not seen yet.
describe("isResolvidaNaoVista", () => {
  const naoVista = { vistoPeloSolicitanteEm: null };

  it("served or accepted with a completed ticket, unseen, counts", () => {
    expect(isResolvidaNaoVista({ status: 3, grupoDaEtapa: "completed", ...naoVista })).toBe(true);
    expect(isResolvidaNaoVista({ status: 1, grupoDaEtapa: "completed", ...naoVista })).toBe(true);
  });

  it("after the opener has seen it, it does not count", () => {
    expect(isResolvidaNaoVista({ status: 3, grupoDaEtapa: "completed", vistoPeloSolicitanteEm: new Date() })).toBe(
      false
    );
  });

  it("what has not finished yet does not count", () => {
    expect(isResolvidaNaoVista({ status: 1, grupoDaEtapa: "started", ...naoVista })).toBe(false);
    expect(isResolvidaNaoVista({ status: -2, grupoDaEtapa: "triage", ...naoVista })).toBe(false);
  });
});
