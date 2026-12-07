/**
 * Post-service: pure screen rules (form payload, options by permission, queue
 * and report parameters, completion stage, item link, and when to offer
 * "Finish and do post-service").
 * Run with `bun test core/components/pos-atendimento`.
 */
import { describe, expect, it } from "bun:test";
import {
  POS_FILTROS_INICIAIS,
  POS_FORM_VAZIO,
  buildPosFilaParams,
  buildPosPayload,
  buildSatisfacaoParams,
  findCompletedStateId,
  getAlvoLink,
  getMeioContatoOptions,
  isConcluirComPosVisivel,
} from "@/components/pos-atendimento/helpers";

describe("form payload", () => {
  const form = { ...POS_FORM_VAZIO, expectativa: "4", classificacao: "3", meio_contato: "1", observacao: " ok " };

  it("a ticket sends the codes as numbers and does not send the resolved problem", () => {
    expect(buildPosPayload({ ...form, problema_resolvido: "sim" }, "issue")).toEqual({
      expectativa: 4,
      classificacao: 3,
      meio_contato: 1,
      observacao: "ok",
    });
  });

  it("a visit sends the resolved problem", () => {
    expect(buildPosPayload({ ...form, problema_resolvido: "parcial" }, "visit")).toMatchObject({
      problema_resolvido: "parcial",
    });
  });

  it("an empty field goes as null so the API flags the field", () => {
    expect(buildPosPayload(POS_FORM_VAZIO, "issue")).toMatchObject({ expectativa: null, classificacao: null });
  });
});

describe("contact methods", () => {
  it("internal communicator only for verifiers", () => {
    expect(getMeioContatoOptions(false).map((o) => o.value)).toEqual(["1", "2", "4", "5"]);
    expect(getMeioContatoOptions(true).map((o) => o.value)).toEqual(["1", "2", "4", "5", "6"]);
  });
});

describe("parameters", () => {
  it("the queue carries the tab, the page and only the filled filters", () => {
    expect(
      buildPosFilaParams(
        { ...POS_FILTROS_INICIAIS, situacao: "to_verify", entity_id: "e1", desde: "2026-09-01" },
        2,
        25
      )
    ).toEqual({
      situacao: "to_verify",
      origem: "all",
      entity_id: "e1",
      desde: "2026-09-01",
      per_page: "25",
      cursor: "25:2:0",
    });
  });

  it("the report ignores tab and assignee", () => {
    expect(
      buildSatisfacaoParams({ ...POS_FILTROS_INICIAIS, situacao: "verified", responsavel_id: "u1", project_id: "p1" })
    ).toEqual({ origem: "all", project_id: "p1" });
  });
});

describe("completion stage", () => {
  it("picks the first completed stage by order", () => {
    expect(
      findCompletedStateId([
        { id: "b", group: "completed", sequence: 50 },
        { id: "a", group: "started", sequence: 10 },
        { id: "c", group: "completed", sequence: 40 },
      ])
    ).toBe("c");
    expect(findCompletedStateId([{ id: "a", group: "started", sequence: 1 }])).toBeNull();
  });
});

describe("queue item link", () => {
  it("a ticket opens in the system; a visit opens on the visits screen", () => {
    expect(getAlvoLink("ws", { origem: "issue", id: "i1", project_id: "p1" })).toBe("/ws/projects/p1/issues/i1");
    expect(getAlvoLink("ws", { origem: "visit", id: "v1", project_id: null })).toBe("/ws/visits/v1");
  });
});

describe("Finish and do post-service", () => {
  it("shows for recorders while the ticket is still in progress", () => {
    expect(isConcluirComPosVisivel({ stateGroup: "started", canRecord: true })).toBe(true);
    expect(isConcluirComPosVisivel({ stateGroup: "completed", canRecord: true })).toBe(false);
    expect(isConcluirComPosVisivel({ stateGroup: "cancelled", canRecord: true })).toBe(false);
    expect(isConcluirComPosVisivel({ stateGroup: "started", canRecord: false })).toBe(false);
  });
});
