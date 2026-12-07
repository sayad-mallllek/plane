/**
 * "Record" column of the audit trail.
 * Run with `bun test core/components/audit`.
 */
import { describe, expect, it } from "bun:test";
import { caminhoDoRegistro, rotuloDoRegistro } from "@/components/audit/registro";
import type { TAuditLog } from "@/services/audit.service";

const log = (registro: TAuditLog["registro"]): TAuditLog =>
  ({
    id: "log-1",
    entity: "issue",
    entity_id: "b9cc59d1-0000-0000-0000-000000000000",
    action: "view",
    registro,
  }) as TAuditLog;

describe("rotuloDoRegistro", () => {
  it("uses the label the backend resolved", () => {
    expect(
      rotuloDoRegistro(log({ tipo: "issue", id: "x", rotulo: "Chamado QLT-12 Erro no IPTU", caminho: null }), "Chamado")
    ).toBe("Chamado QLT-12 Erro no IPTU");
  });

  it("without the resolved field, falls back to the type and the start of the id", () => {
    expect(rotuloDoRegistro(log(null), "Chamado")).toBe("Chamado b9cc59d1");
  });

  it("blank label also falls back to the safety text", () => {
    expect(rotuloDoRegistro(log({ tipo: "issue", id: "x", rotulo: "   ", caminho: null }), "Chamado")).toBe(
      "Chamado b9cc59d1"
    );
  });
});

describe("caminhoDoRegistro", () => {
  it("returns the route when the record can be opened", () => {
    expect(
      caminhoDoRegistro(log({ tipo: "issue", id: "x", rotulo: "Chamado", caminho: "/quality/projects/p/issues/i" }))
    ).toBe("/quality/projects/p/issues/i");
  });

  it("record without a screen (or removed) does not become a link", () => {
    expect(caminhoDoRegistro(log({ tipo: "attachment", id: "x", rotulo: "Anexo nota.pdf", caminho: null }))).toBeNull();
    expect(caminhoDoRegistro(log(null))).toBeNull();
  });
});
