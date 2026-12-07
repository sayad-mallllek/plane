/**
 * Issue "Change system": pure rules, no database. Which stage receives the new
 * issue at the destination, which stage receives the old one (cancelled), how
 * labels are matched by name and when the request is rejected.
 */
import { describe, expect, it } from "bun:test";
import {
  MENSAGENS_DE_ALTERAR_SISTEMA,
  buildIdentificador,
  buildPlanoDeEtiquetas,
  findEtapaCancelada,
  pickEtapaInicial,
  requireDestinoValido,
  requireNaoMovido,
} from "@modules/issue/alterar-sistema.rules";

const etapa = (
  id: string,
  name: string,
  group: string,
  extra: Partial<{ default: boolean; sequence: number }> = {}
) => ({
  id,
  name,
  group,
  default: extra.default ?? false,
  sequence: extra.sequence ?? 1000,
});

const DESTINO = [
  etapa("triagem", "Triagem", "triage", { sequence: 1 }),
  etapa("backlog", "Backlog", "backlog", { default: true, sequence: 2 }),
  etapa("fazendo", "Em desenvolvimento", "started", { sequence: 3 }),
  etapa("teste", "Em Teste", "started", { sequence: 4 }),
  etapa("cancelado", "Cancelado", "cancelled", { sequence: 9 }),
];

describe("pickEtapaInicial", () => {
  it("prefers the stage with the same name, ignoring case", () => {
    expect(pickEtapaInicial(DESTINO, { name: "em teste", group: "started" })?.id).toBe("teste");
  });

  it("without the same name, uses the first stage of the same group", () => {
    expect(pickEtapaInicial(DESTINO, { name: "Codificando", group: "started" })?.id).toBe("fazendo");
  });

  it("without matching name or group, uses the destination's default stage", () => {
    expect(pickEtapaInicial(DESTINO, { name: "Pronto", group: "completed" })?.id).toBe("backlog");
  });

  it("an issue without a stage goes to the default one", () => {
    expect(pickEtapaInicial(DESTINO, null)?.id).toBe("backlog");
  });

  it("a destination without a default stage uses the first by order", () => {
    const semPadrao = DESTINO.map((e) => ({ ...e, default: false })).toReversed();
    expect(pickEtapaInicial(semPadrao, { name: "Pronto", group: "completed" })?.id).toBe("triagem");
  });

  it("a destination with no stages returns null", () => {
    expect(pickEtapaInicial([], { name: "Backlog", group: "backlog" })).toBeNull();
  });
});

describe("findEtapaCancelada", () => {
  it("finds the stage in the cancelled group", () => {
    expect(findEtapaCancelada(DESTINO)?.id).toBe("cancelado");
  });

  it("with more than one, the first by order wins", () => {
    const duas = [
      etapa("b", "Recusado", "cancelled", { sequence: 20 }),
      etapa("a", "Cancelado", "cancelled", { sequence: 10 }),
    ];
    expect(findEtapaCancelada(duas)?.id).toBe("a");
  });

  it("without a cancelled stage returns null", () => {
    expect(findEtapaCancelada(DESTINO.filter((e) => e.group !== "cancelled"))).toBeNull();
  });
});

describe("buildPlanoDeEtiquetas", () => {
  it("reuses the destination label with the same name and creates only the missing ones", () => {
    const plano = buildPlanoDeEtiquetas(
      [
        { name: "Erro", color: "#f00" },
        { name: " Relatório ", color: "#0f0" },
        { name: "Urgente", color: "#00f" },
      ],
      [
        { id: "l1", name: "erro" },
        { id: "l2", name: "Relatório" },
      ]
    );
    expect(plano.existentes).toEqual(["l1", "l2"]);
    expect(plano.criar).toEqual([{ name: "Urgente", color: "#00f" }]);
  });

  it("does not create the same label twice", () => {
    const plano = buildPlanoDeEtiquetas(
      [
        { name: "Nova", color: "#111" },
        { name: "nova", color: "#222" },
      ],
      []
    );
    expect(plano.criar).toEqual([{ name: "Nova", color: "#111" }]);
  });
});

describe("request validation", () => {
  it("requires the destination system, in the project_id_destino field", () => {
    expect(() => requireDestinoValido("origem", undefined)).toThrow(MENSAGENS_DE_ALTERAR_SISTEMA.destinoObrigatorio);
    try {
      requireDestinoValido("origem", "");
    } catch (erro) {
      expect(erro).toMatchObject({ status: 400, path: "project_id_destino" });
    }
  });

  it("rejects the system itself as the destination", () => {
    expect(() => requireDestinoValido("origem", "origem")).toThrow(MENSAGENS_DE_ALTERAR_SISTEMA.mesmoSistema);
  });

  it("returns the destination when it is another system", () => {
    expect(requireDestinoValido("origem", "destino")).toBe("destino");
  });

  it("rejects an issue that has already been moved", () => {
    expect(() => requireNaoMovido({ movedToIssueId: "novo" })).toThrow(MENSAGENS_DE_ALTERAR_SISTEMA.jaMovido);
    expect(() => requireNaoMovido({ movedToIssueId: null })).not.toThrow();
  });

  it("no message contains an em dash", () => {
    for (const mensagem of Object.values(MENSAGENS_DE_ALTERAR_SISTEMA)) expect(mensagem).not.toContain("—");
  });
});

describe("buildIdentificador", () => {
  it("joins the system identifier and the sequence", () => {
    expect(buildIdentificador("SIART", 123)).toBe("SIART-123");
  });
});
