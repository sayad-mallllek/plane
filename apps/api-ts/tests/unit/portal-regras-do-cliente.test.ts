/**
 * What the client can do with a request in the portal, where the ticket
 * goes when they reopen or close it, and how the rating is read. Pure, no database.
 */
import { describe, expect, it } from "bun:test";
import {
  EXPECTATIVAS,
  NOTAS_DE_ATENDIMENTO,
  pickEstadoDeEncerramento,
  pickEstadoDeReabertura,
  readAcoesDoCliente,
  readAvaliacao,
  readTextoDaInteracao,
} from "@modules/portal/regras-do-cliente";

const PENDENTE = -2;
const ACEITA = 1;
const RECUSADA = -1;
const DUPLICADA = 2;
const ATENDIDA = 3;

const NENHUMA = { responder: false, reabrir: false, encerrar: false, avaliar: false };

describe("readAcoesDoCliente", () => {
  it("in progress: replies and closes, does not reopen or rate", () => {
    expect(readAcoesDoCliente({ intakeStatus: ACEITA, grupo: "started", avaliada: false })).toEqual({
      responder: true,
      reabrir: false,
      encerrar: true,
      avaliar: false,
    });
  });

  it("still in triage it also accepts a reply and closing", () => {
    expect(readAcoesDoCliente({ intakeStatus: PENDENTE, grupo: "triage", avaliada: false })).toMatchObject({
      responder: true,
      encerrar: true,
    });
  });

  it("completed: reopens and rates as long as it has not been rated", () => {
    expect(readAcoesDoCliente({ intakeStatus: ATENDIDA, grupo: "completed", avaliada: false })).toEqual({
      responder: false,
      reabrir: true,
      encerrar: false,
      avaliar: true,
    });
  });

  it("completed and already rated: only reopens", () => {
    expect(readAcoesDoCliente({ intakeStatus: ATENDIDA, grupo: "completed", avaliada: true })).toEqual({
      ...NENHUMA,
      reabrir: true,
    });
  });

  it("canceled by the team: nothing to do", () => {
    expect(readAcoesDoCliente({ intakeStatus: ACEITA, grupo: "cancelled", avaliada: false })).toEqual(NENHUMA);
  });

  it("declined or duplicated in triage: nothing to do, whatever the state", () => {
    expect(readAcoesDoCliente({ intakeStatus: RECUSADA, grupo: "started", avaliada: false })).toEqual(NENHUMA);
    expect(readAcoesDoCliente({ intakeStatus: DUPLICADA, grupo: "completed", avaliada: false })).toEqual(NENHUMA);
  });
});

const estado = (name: string, group: string, sequence: number, isDefault = false) => ({
  id: name,
  name,
  group,
  sequence,
  default: isDefault,
});

const PADRAO = [
  estado("Triagem", "triage", 1000),
  estado("Pendências", "backlog", 5000, true),
  estado("A Fazer", "unstarted", 10000),
  estado("Em Análise", "started", 20000),
  estado("Em Desenvolvimento", "started", 25000),
  estado("Concluído", "completed", 40000),
  estado("Cancelado", "cancelled", 50000),
];

describe("pickEstadoDeReabertura", () => {
  it("goes back to Em Análise, the same stage as when triage accepts", () => {
    expect(pickEstadoDeReabertura(PADRAO)?.name).toBe("Em Análise");
  });

  it("without Em Análise, falls back to the first in-progress state", () => {
    const semAnalise = PADRAO.filter((e) => e.name !== "Em Análise");
    expect(pickEstadoDeReabertura(semAnalise)?.name).toBe("Em Desenvolvimento");
  });

  it("with no in-progress state, falls back to the project default", () => {
    const soBasico = PADRAO.filter((e) => e.group !== "started");
    expect(pickEstadoDeReabertura(soBasico)?.name).toBe("Pendências");
  });

  it("with nothing suitable, returns null", () => {
    expect(pickEstadoDeReabertura([estado("Concluído", "completed", 1)])).toBeNull();
  });
});

describe("pickEstadoDeEncerramento", () => {
  it("goes to Concluído", () => {
    expect(pickEstadoDeEncerramento(PADRAO)?.name).toBe("Concluído");
  });

  it("without Concluído, uses the first state in the completed group", () => {
    const renomeado = [estado("Feito", "completed", 3), estado("Entregue", "completed", 2)];
    expect(pickEstadoDeEncerramento(renomeado)?.name).toBe("Entregue");
  });

  it("a project with no completed state returns null", () => {
    expect(pickEstadoDeEncerramento([estado("A Fazer", "unstarted", 1)])).toBeNull();
  });
});

describe("readAvaliacao", () => {
  it("accepts rating and expectation within the scales, with optional comment", () => {
    expect(readAvaliacao({ nota_atendimento: 3, expectativa: 4, comentario: "  Resolveu rápido.  " })).toEqual({
      notaAtendimento: 3,
      expectativa: 4,
      comentario: "Resolveu rápido.",
    });
    expect(readAvaliacao({ nota_atendimento: "1", expectativa: "2" })).toEqual({
      notaAtendimento: 1,
      expectativa: 2,
      comentario: null,
    });
  });

  it("rejects with the error on the missing field", () => {
    const recusa = (() => {
      try {
        readAvaliacao({ nota_atendimento: 9 });
        return null;
      } catch (erro) {
        return erro as any;
      }
    })();
    expect(recusa.status).toBe(400);
    expect(recusa.errors.map((e: any) => e.path).toSorted()).toEqual(["expectativa", "nota_atendimento"]);
  });

  it("the scales are those of the old support", () => {
    expect(NOTAS_DE_ATENDIMENTO).toEqual({ 1: "Poor", 2: "Good", 3: "Great" });
    expect(EXPECTATIVAS).toEqual({ 1: "Not what I needed", 2: "No", 3: "Partially", 4: "Yes" });
  });
});

describe("readTextoDaInteracao", () => {
  it("cleans the client's HTML and returns the plain text alongside", () => {
    expect(readTextoDaInteracao("<p>Ainda <b>dá</b> erro<script>x()</script></p>")).toEqual({
      html: "<p>Ainda <strong>dá</strong> erro</p>",
      texto: "Ainda dá erro",
    });
  });

  it("empty text (markup only) returns null", () => {
    expect(readTextoDaInteracao("<p> </p><p><br></p>")).toBeNull();
    expect(readTextoDaInteracao(undefined)).toBeNull();
  });
});
