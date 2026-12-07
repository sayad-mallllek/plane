/**
 * Entity status coming from the legacy intranet: `entidades_situacao`
 * ("descongelado" is an active customer, "congelado" is no longer) and
 * `entidades_status` (1 active, 0 deleted). It is the rule the importer and the
 * sync script use for `is_active` and `frozen_at` in Plane.
 */
import { describe, expect, it } from "bun:test";
import { readSituacaoDaEntidade } from "@scripts/situacao-da-entidade-legado";

describe("readSituacaoDaEntidade", () => {
  it("descongelado with status 1 is an active and non-frozen customer", () => {
    expect(readSituacaoDaEntidade({ situacao: "descongelado", status: 1 })).toEqual({
      isActive: true,
      congelada: false,
    });
  });

  it("congelado is no longer a customer: inactive and frozen", () => {
    expect(readSituacaoDaEntidade({ situacao: "congelado", status: 1 })).toEqual({ isActive: false, congelada: true });
  });

  it("status 0 is inactive even when descongelado", () => {
    expect(readSituacaoDaEntidade({ situacao: "descongelado", status: 0 })).toEqual({
      isActive: false,
      congelada: false,
    });
  });

  it("an empty or unknown status counts as frozen, so as not to show who is unknown", () => {
    expect(readSituacaoDaEntidade({ situacao: null, status: 1 })).toEqual({ isActive: false, congelada: true });
    expect(readSituacaoDaEntidade({ situacao: " Descongelado ", status: 1 })).toEqual({
      isActive: true,
      congelada: false,
    });
  });
});
