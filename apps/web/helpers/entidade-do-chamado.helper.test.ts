/**
 * The entity the ticket shows (11/23/2026). The shared list brings only the
 * ACTIVE ones; the ticket's may be inactive, and then the one that came with it wins.
 * Searching the list again until finding the inactive one left the screen in an
 * endless loop of requests.
 */
import { describe, expect, it } from "bun:test";
import { readEntidadeDoChamado } from "@/helpers/entidade-do-chamado.helper";

const ATIVA = { id: "e1", name: "Câmara" };
const INATIVA = { id: "e2", name: "Prefeitura antiga" };

describe("readEntidadeDoChamado", () => {
  it("the one from the active list, when it is there", () => {
    expect(readEntidadeDoChamado([ATIVA], { entity_id: "e1", entity: null })).toBe(ATIVA);
  });

  it("inactive: the one that came with the ticket", () => {
    expect(readEntidadeDoChamado([ATIVA], { entity_id: "e2", entity: INATIVA })).toBe(INATIVA);
  });

  it("without an entity, none", () => {
    expect(readEntidadeDoChamado([ATIVA], { entity_id: null })).toBeNull();
    expect(readEntidadeDoChamado(undefined, { entity_id: "e9" })).toBeNull();
  });
});
