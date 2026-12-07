/**
 * The reason for the decisions about the request (reject, not attended, reopen)
 * comes from the rich text editor in `motivo_html` (23/11/2026). The HTML goes
 * through the portal allowlist and the minimum counts only the visible text. The
 * `motivo` in plain text still works for those who already called it that way.
 */
import { describe, expect, it } from "bun:test";
import { buildComentarioComMotivo, readMotivoEscrito } from "@modules/solicitacao/motivo-escrito.rules";

const SEM_MOTIVO = "Escreva o motivo com pelo menos 10 caracteres.";

const readErro = (corpo: Record<string, unknown>) => {
  try {
    readMotivoEscrito(corpo, SEM_MOTIVO);
    return null;
  } catch (erro) {
    return erro as { status: number; path: string; message: string };
  }
};

describe("readMotivoEscrito", () => {
  it("rich text: the formatting stays, what is not in the allowlist goes", () => {
    const motivo = readMotivoEscrito(
      { motivo_html: '<p>Cliente <strong>não aceitou</strong> a recusa.</p><script>alert(1)</script><img src="x">' },
      SEM_MOTIVO
    );
    expect(motivo.html).toBe("<p>Cliente <strong>não aceitou</strong> a recusa.</p>");
    expect(motivo.texto).toBe("Cliente não aceitou a recusa.");
  });

  it("short rich text comes back to the motivo_html field", () => {
    expect(readErro({ motivo_html: "<p><strong>curto</strong></p>" })).toEqual({
      status: 400,
      path: "motivo_html",
      message: SEM_MOTIVO,
    });
    expect(readErro({ motivo_html: "<p></p>" })?.path).toBe("motivo_html");
  });

  it("plain text is escaped and becomes a paragraph", () => {
    const motivo = readMotivoEscrito({ motivo: "  <b>duplicado</b> do outro\nchamado  " }, SEM_MOTIVO);
    expect(motivo.html).toBe("<p>&lt;b&gt;duplicado&lt;/b&gt; do outro<br />chamado</p>");
    expect(motivo.texto).toBe("<b>duplicado</b> do outro\nchamado");
  });

  it("short or missing plain text comes back to the motivo field", () => {
    expect(readErro({ motivo: "não" })?.path).toBe("motivo");
    expect(readErro({})?.path).toBe("motivo");
  });
});

describe("buildComentarioComMotivo", () => {
  it("the title in bold and the reason right below", () => {
    const motivo = { html: "<p>Cliente <em>insiste</em>.</p>", texto: "Cliente insiste." };
    expect(buildComentarioComMotivo("Solicitação reaberta.", motivo)).toEqual({
      html: "<p><strong>Solicitação reaberta.</strong></p><p>Cliente <em>insiste</em>.</p>",
      texto: "Solicitação reaberta. Cliente insiste.",
    });
  });
});
