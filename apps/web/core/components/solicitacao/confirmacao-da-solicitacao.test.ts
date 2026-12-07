/**
 * After opening: the number support copies and gives to the customer.
 * Run with `bun test core/components/solicitacao`.
 */
import { describe, expect, it } from "bun:test";
import { buildConfirmacaoDaSolicitacao } from "@/components/solicitacao/confirmacao-da-solicitacao";

describe("buildConfirmacaoDaSolicitacao", () => {
  it("the number for the customer is the yearly one; the system number comes along", () => {
    expect(
      buildConfirmacaoDaSolicitacao(
        { ticket_number: "12-2026", label: "RECURS-7590", project_name: "Recursos Humanos" },
        false
      )
    ).toEqual({
      numeroParaOCliente: "12-2026",
      numeroNoSistema: "Recursos Humanos · RECURS-7590",
      aviso: "It is in the system's triage.",
    });
  });

  it("without a yearly number, the system one is what is given to the customer", () => {
    expect(buildConfirmacaoDaSolicitacao({ ticket_number: null, label: "RECURS-7590" }, false)).toMatchObject({
      numeroParaOCliente: "RECURS-7590",
      numeroNoSistema: null,
    });
  });

  it("a stalled customer warns that the Quality Department was notified", () => {
    expect(buildConfirmacaoDaSolicitacao({ ticket_number: "12-2026", label: "RECURS-7590" }, true).aviso).toBe(
      "Customer blocked. The Quality Department has been notified of the situation, with urgent priority."
    );
  });
});
