/**
 * Attached database: rules without a database. The backup number, the marker in the
 * HTML, the parameters that go to the plugin and the entity name (the plugin
 * only knows the SAC code; the name comes from Plane).
 */
import { describe, expect, it } from "bun:test";
import {
  NIVEIS_DA_BUSCA,
  addNomesDasEntidades,
  filterMesesRecentes,
  isMesPermitido,
  buildMarcaDoEnvio,
  pickParametros,
  readEnvio,
} from "@modules/banco-anexo/banco-anexo.rules";

describe("attached database", () => {
  it("the backup number is digits only", () => {
    expect(readEnvio("123")).toBe("123");
    expect(() => readEnvio("12a")).toThrow();
    expect(() => readEnvio("1;DROP")).toThrow();
  });

  it("the marker is the attribute the block writes into the HTML", () => {
    expect(buildMarcaDoEnvio("123")).toBe('data-envio="123"');
  });

  it("only the level's parameters go to the plugin", () => {
    expect(
      pickParametros(NIVEIS_DA_BUSCA.entidades, { system_id: "1", mes: "2026-11", search: "x", vazio: "" })
    ).toEqual({ system_id: "1", mes: "2026-11" });
  });

  it("the entity name comes from Plane, by the SAC code", () => {
    const corpo = {
      data: [
        { entity_code: "77", arquivos: 2 },
        { entity_code: "88", arquivos: 1 },
      ],
    };
    expect(addNomesDasEntidades(corpo, new Map([["77", "CAMARA DE ANGELICA"]]))).toEqual({
      data: [
        { entity_code: "77", arquivos: 2, entity_name: "CAMARA DE ANGELICA" },
        { entity_code: "88", arquivos: 1, entity_name: null },
      ],
    });
  });
});

describe("only the recent databases", () => {
  const novembro = new Date("2026-11-19T12:00:00-04:00");
  const janeiro = new Date("2027-01-10T12:00:00-04:00");

  it("the current month and the previous one of the same year count", () => {
    expect(isMesPermitido("2026-11", novembro)).toBe(true);
    expect(isMesPermitido("2026-10", novembro)).toBe(true);
    expect(isMesPermitido("2026-09", novembro)).toBe(false);
    expect(isMesPermitido("2025-11", novembro)).toBe(false);
  });

  it("in January, only January: December is from another year", () => {
    expect(isMesPermitido("2027-01", janeiro)).toBe(true);
    expect(isMesPermitido("2026-12", janeiro)).toBe(false);
  });

  it("the plugin's month list keeps only the recent ones", () => {
    const corpo = { data: [{ mes: "2026-11" }, { mes: "2026-10" }, { mes: "2026-09" }, { mes: "2025-11" }] };
    expect(filterMesesRecentes(corpo, novembro)).toEqual({ data: [{ mes: "2026-11" }, { mes: "2026-10" }] });
  });
});
