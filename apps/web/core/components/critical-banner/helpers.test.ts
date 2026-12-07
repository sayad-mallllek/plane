/**
 * Urgent tickets banner: which event of the SSE bus makes the banner
 * fetch the list again. Run with `bun test core/components/critical-banner`.
 */
import { describe, expect, it } from "bun:test";
import {
  buildDestinoNaFaixa,
  buildOndeEstaNaFaixa,
  isEventoDaFaixaDeUrgentes,
} from "@/components/critical-banner/helpers";

const naFaixa = ["urgente-1"];

describe("isEventoDaFaixaDeUrgentes", () => {
  it("banner ticket that stopped being urgent disappears at once", () => {
    expect(
      isEventoDaFaixaDeUrgentes({ entity: "issue", action: "update", id: "urgente-1", priority: "low" }, naFaixa)
    ).toBe(true);
  });

  it("ticket that became urgent appears at once", () => {
    expect(
      isEventoDaFaixaDeUrgentes({ entity: "issue", action: "update", id: "outro", priority: "urgent" }, naFaixa)
    ).toBe(true);
  });

  it("ticket created urgent appears at once", () => {
    expect(
      isEventoDaFaixaDeUrgentes({ entity: "issue", action: "create", id: "novo", priority: "urgent" }, naFaixa)
    ).toBe(true);
  });

  it("banner ticket completed or deleted leaves the banner", () => {
    expect(
      isEventoDaFaixaDeUrgentes({ entity: "issue", action: "update", id: "urgente-1", priority: "urgent" }, naFaixa)
    ).toBe(true);
    expect(isEventoDaFaixaDeUrgentes({ entity: "issue", action: "delete", id: "urgente-1" }, naFaixa)).toBe(true);
  });

  it("ticket outside the banner and without urgency changes nothing", () => {
    expect(
      isEventoDaFaixaDeUrgentes({ entity: "issue", action: "update", id: "outro", priority: "high" }, naFaixa)
    ).toBe(false);
    expect(
      isEventoDaFaixaDeUrgentes({ entity: "issue", action: "create", id: "novo", priority: "none" }, naFaixa)
    ).toBe(false);
    expect(
      isEventoDaFaixaDeUrgentes({ entity: "issue", action: "delete", id: "outro", priority: "low" }, naFaixa)
    ).toBe(false);
  });

  it("ticket event without priority revalidates, because there is no way to know", () => {
    expect(isEventoDaFaixaDeUrgentes({ entity: "issue", action: "update", id: "outro" }, naFaixa)).toBe(true);
    expect(isEventoDaFaixaDeUrgentes({ entity: "issue", action: "update", id: "outro", priority: null }, naFaixa)).toBe(
      true
    );
  });

  it("event that is not about a ticket does not touch the banner", () => {
    expect(
      isEventoDaFaixaDeUrgentes({ entity: "comment", action: "create", id: "c1", issue_id: "urgente-1" }, naFaixa)
    ).toBe(false);
    expect(isEventoDaFaixaDeUrgentes({ entity: "mural", action: "update" }, naFaixa)).toBe(false);
  });
});

describe("buildOndeEstaNaFaixa", () => {
  it("shows the stage and the department the ticket is in", () => {
    expect(buildOndeEstaNaFaixa({ state: { name: "Em Análise" }, setor: "Qualidade" })).toBe("Em Análise · Qualidade");
  });

  it("without a department, only the stage; without a stage, only the department", () => {
    expect(buildOndeEstaNaFaixa({ state: { name: "Triagem" }, setor: null })).toBe("Triagem");
    expect(buildOndeEstaNaFaixa({ state: null, setor: "TI" })).toBe("TI");
  });
});

const urgente = (solicitacao_status: number | null) => ({
  id: "chamado-1",
  project: { id: "sistema-1" },
  solicitacao_status,
});

describe("buildDestinoNaFaixa", () => {
  const linkDoChamado = "/quality/projects/sistema-1/issues/chamado-1/";

  it("request not yet accepted opens the request, to accept or refuse", () => {
    for (const status of [-3, -2, 0]) {
      expect(buildDestinoNaFaixa(urgente(status), "quality")).toBe(
        "/quality/global-intake/?projectId=sistema-1&inboxIssueId=chamado-1"
      );
    }
  });

  it("request already accepted or handled opens the ticket", () => {
    expect(buildDestinoNaFaixa(urgente(1), "quality")).toBe(linkDoChamado);
    expect(buildDestinoNaFaixa(urgente(3), "quality")).toBe(linkDoChamado);
  });

  it("open ticket without a request opens the ticket", () => {
    expect(buildDestinoNaFaixa(urgente(null), "quality")).toBe(linkDoChamado);
  });
});
