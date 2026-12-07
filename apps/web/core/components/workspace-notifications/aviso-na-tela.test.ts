/**
 * The on-screen notice when a notification arrives: before, it only went to the
 * operating system, which asks for permission and HTTPS, and Quality did not see
 * the stalled customer. Run with `bun test core/components/workspace-notifications`.
 */
import { describe, expect, it } from "bun:test";
import { buildAvisoNaTela } from "@/components/workspace-notifications/aviso-na-tela";

describe("buildAvisoNaTela", () => {
  it("a stalled customer comes as an alert", () => {
    expect(
      buildAvisoNaTela({
        title: "Cliente parado: nova solicitação",
        message_html: "Folha não fecha",
        data: { urgente: true },
      })
    ).toEqual({ tipo: "alerta", titulo: "Cliente parado: nova solicitação", mensagem: "Folha não fecha" });
  });

  it("the rest comes as information, with a default title when missing", () => {
    expect(buildAvisoNaTela({ title: "", message_html: "Relatório", data: {} })).toEqual({
      tipo: "informacao",
      titulo: "Ticket update",
      mensagem: "Relatório",
    });
  });
});
