import { describe, expect, it } from "bun:test";
import {
  ROTULO_DA_ORIGEM,
  getAvisoDoTextoOriginal,
  getRotuloDaPrioridade,
  hasSolicitacaoDeOrigem,
} from "@/components/issues/issue-detail/solicitacao-de-origem/solicitacao-de-origem.rules";

describe("origin request", () => {
  it("there is a request line only when the ticket was born from one", () => {
    expect(hasSolicitacaoDeOrigem({ solicitacao: null })).toBe(false);
    expect(hasSolicitacaoDeOrigem({})).toBe(false);
    expect(hasSolicitacaoDeOrigem({ solicitacao: { is_texto_atual: true } as never })).toBe(true);
  });

  it("warns when the shown text is the current one, with no earlier version", () => {
    expect(getAvisoDoTextoOriginal({ is_texto_atual: true })).toBe("No earlier edits. This is the current text.");
    expect(getAvisoDoTextoOriginal({ is_texto_atual: false })).toBeNull();
  });

  it("each origin has a label, no dash", () => {
    expect(ROTULO_DA_ORIGEM).toEqual({ chat: "Chat", portal: "Customer portal", app: "App" });
    for (const rotulo of Object.values(ROTULO_DA_ORIGEM)) expect(rotulo).not.toContain("—");
  });

  it("translates the requested priority", () => {
    expect(getRotuloDaPrioridade("urgent")).toBe("Urgent");
    expect(getRotuloDaPrioridade("none")).toBe("No priority");
  });
});
