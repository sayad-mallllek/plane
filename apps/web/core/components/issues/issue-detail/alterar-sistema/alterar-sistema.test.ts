import { describe, expect, it } from "bun:test";
import {
  buildDicaDoChamadoMovido,
  buildLinkDoChamadoMovido,
  listSistemasDeDestino,
} from "@/components/issues/issue-detail/alterar-sistema/alterar-sistema.rules";

const movido = { id: "n1", project_id: "p2", sequence_id: 123, project_identifier: "SIART" };

describe("ticket moved between systems", () => {
  it("the link goes to the ticket on the other side by the identifier", () => {
    expect(buildLinkDoChamadoMovido("quality", movido)).toBe("/quality/browse/SIART-123/");
  });

  it("the hint says where it went or where it came from", () => {
    expect(buildDicaDoChamadoMovido("para", movido)).toBe("Moved to SIART-123");
    expect(buildDicaDoChamadoMovido("de", { ...movido, project_identifier: "INTEG1", sequence_id: 24 })).toBe(
      "Came from INTEG1-24"
    );
  });
});

describe("listSistemasDeDestino", () => {
  it("removes the current system and sorts by name", () => {
    const sistemas = [
      { id: "a", name: "Siart" },
      { id: "b", name: "Contabilidade" },
      { id: "c", name: "Integração" },
    ];
    expect(listSistemasDeDestino(sistemas, "c").map((s) => s.id)).toEqual(["b", "a"]);
  });

  it("ignores a system that has not loaded yet", () => {
    expect(listSistemasDeDestino([undefined, { id: "a", name: "Siart" }], "x").map((s) => s.id)).toEqual(["a"]);
  });
});
