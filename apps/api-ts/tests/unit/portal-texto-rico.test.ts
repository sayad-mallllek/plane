/**
 * The rich text that arrives from the portal.
 *
 * Whoever types there is an outsider, without a Plane account, and what they
 * write ends up in the issue description — which the team opens in the product
 * editor. That is why the text is cleaned on the server: anything not on the
 * allowlist is dropped, and no security decision is left to the customer's browser.
 */
import { describe, expect, it } from "bun:test";
import { limparTextoDoCliente, textoSemMarcacao } from "@modules/portal/texto-rico";

describe("limparTextoDoCliente", () => {
  it("keeps the formatting the customer actually uses", () => {
    const html = limparTextoDoCliente(
      "<p>Isto é <strong>urgente</strong> e <em>trava</em> tudo.</p><ul><li>Um</li><li>Dois</li></ul>"
    );
    expect(html).toBe("<p>Isto é <strong>urgente</strong> e <em>trava</em> tudo.</p><ul><li>Um</li><li>Dois</li></ul>");
  });

  it("normalizes what the browser produces: div becomes a paragraph, b becomes strong", () => {
    expect(limparTextoDoCliente("<div>Linha</div>")).toBe("<p>Linha</p>");
    expect(limparTextoDoCliente("<p><b>Forte</b> e <i>torto</i></p>")).toBe(
      "<p><strong>Forte</strong> e <em>torto</em></p>"
    );
  });

  it("removes script and its content", () => {
    expect(limparTextoDoCliente("<p>Antes</p><script>alert(1)</script><p>Depois</p>")).toBe(
      "<p>Antes</p><p>Depois</p>"
    );
    expect(limparTextoDoCliente("<style>body{display:none}</style><p>Oi</p>")).toBe("<p>Oi</p>");
  });

  it("removes any attribute, including event ones", () => {
    expect(limparTextoDoCliente('<p onclick="roubar()" style="color:red">Oi</p>')).toBe("<p>Oi</p>");
  });

  it("keeps only http, https, and mailto links", () => {
    expect(limparTextoDoCliente('<a href="https://gov.br">gov</a>')).toContain('href="https://gov.br"');
    expect(limparTextoDoCliente('<a href="mailto:a@b.com">e-mail</a>')).toContain('href="mailto:a@b.com"');
    // Rejected address: the link disappears, the text stays.
    expect(limparTextoDoCliente('<a href="javascript:alert(1)">clique</a>')).toBe("<p>clique</p>");
    expect(limparTextoDoCliente('<a href="data:text/html,<script>">clique</a>')).toBe("<p>clique</p>");
  });

  it("opens the link in another tab without exposing the origin page", () => {
    const html = limparTextoDoCliente('<a href="https://gov.br">gov</a>');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('target="_blank"');
  });

  it("strips embedded image and video — media comes in as an attachment", () => {
    expect(limparTextoDoCliente('<p>Veja <img src="http://x/y.png" /> aqui</p>')).toBe("<p>Veja  aqui</p>");
    expect(limparTextoDoCliente('<iframe src="http://x"></iframe><p>Oi</p>')).toBe("<p>Oi</p>");
  });

  it("keeps the text of unknown tags", () => {
    expect(limparTextoDoCliente("<p><span>Texto</span> <font>colorido</font></p>")).toBe("<p>Texto colorido</p>");
    // With no block left over, the text gets a paragraph — that is what the product
    // editor expects to receive.
    expect(limparTextoDoCliente("<table><tr><td>Célula</td></tr></table>")).toBe("<p>Célula</p>");
  });

  it("closes what the customer left open", () => {
    expect(limparTextoDoCliente("<p><strong>Sem fim")).toBe("<p><strong>Sem fim</strong></p>");
  });

  it("escapes what is not markup", () => {
    expect(limparTextoDoCliente("<p>1 &lt; 2 &amp; 3 > 0</p>")).toBe("<p>1 &lt; 2 &amp; 3 &gt; 0</p>");
    expect(limparTextoDoCliente("<p>Tom & Jerry</p>")).toBe("<p>Tom &amp; Jerry</p>");
  });

  it("accepts plain text, with no markup at all", () => {
    expect(limparTextoDoCliente("Não consigo entrar no sistema")).toBe("<p>Não consigo entrar no sistema</p>");
  });

  it("returns an empty paragraph when nothing is left", () => {
    expect(limparTextoDoCliente("")).toBe("<p></p>");
    expect(limparTextoDoCliente("<script>alert(1)</script>")).toBe("<p></p>");
    expect(limparTextoDoCliente("   ")).toBe("<p></p>");
  });

  it("cuts absurdly long text instead of keeping everything", () => {
    const enorme = limparTextoDoCliente("<p>" + "a".repeat(50_000) + "</p>");
    expect(enorme.length).toBeLessThan(21_000);
    expect(enorme).toEndWith("</p>");
  });
});

describe("textoSemMarcacao", () => {
  it("returns readable text, for product search", () => {
    expect(textoSemMarcacao("<p>Isto é <strong>urgente</strong></p><ul><li>Um</li></ul>")).toBe("Isto é urgente Um");
  });

  it("restores the entities that were escaped", () => {
    expect(textoSemMarcacao("<p>Tom &amp; Jerry &lt;3</p>")).toBe("Tom & Jerry <3");
  });
});
