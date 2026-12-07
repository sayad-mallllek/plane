/**
 * The client portal page.
 *
 * The contract here is about product, not style: the client signs in to choose the
 * system, open the request and see the ones they opened. Nothing from Plane comes along:
 * no sidebar, no board, no web bundle.
 */
import { describe, expect, it } from "bun:test";
import { paginaDoPortal } from "@modules/portal/pagina";

const html = paginaDoPortal();
const contem = (trecho: string) => html.includes(trecho);

describe("portal page", () => {
  it("has the client's three screens", () => {
    expect(contem('id="tela-entrada"')).toBe(true);
    expect(contem('id="tela-lista"')).toBe(true);
    expect(contem('id="tela-nova"')).toBe(true);
  });

  it("asks for email and password to sign in", () => {
    expect(contem('id="email"')).toBe(true);
    expect(contem('id="senha"')).toBe(true);
  });

  it("offers forgot password and the screen to create the new password", () => {
    expect(contem('id="link-esqueci"')).toBe(true);
    expect(contem('id="tela-esqueci"')).toBe(true);
    expect(contem('id="tela-redefinir"')).toBe(true);
    expect(contem("/esqueci-senha")).toBe(true);
    expect(contem("/redefinir-senha")).toBe(true);
  });

  it("opens the request by choosing the system", () => {
    expect(contem('id="sistema"')).toBe(true);
    expect(contem('id="titulo"')).toBe(true);
    expect(contem('id="descricao"')).toBe(true);
  });

  it("in the detail, talks to the team: reply, close, reopen and rate", () => {
    expect(contem('id="d-conversa"')).toBe(true);
    expect(contem('id="form-resposta"')).toBe(true);
    expect(contem('id="area-resposta"')).toBe(true);
    expect(contem('id="form-encerrar"')).toBe(true);
    expect(contem('id="form-reabrir"')).toBe(true);
    expect(contem('id="form-avaliacao"')).toBe(true);
    for (const rota of ["/interacoes", "/encerrar", "/reabrir", "/avaliacao"]) expect(contem(rota)).toBe(true);
  });

  it("the rating asks the same as the old support", () => {
    for (const opcao of ["It was not what I needed", "Partially", "Great", "Good", "Poor"]) {
      expect(contem(opcao)).toBe(true);
    }
  });

  it("shows the entity's technical visits, by status, with the report", () => {
    expect(contem('id="tela-visitas"')).toBe(true);
    expect(contem('id="tela-visita"')).toBe(true);
    expect(contem("/visitas")).toBe(true);
    for (const situacao of ["abertas", "efetivadas", "vencidas"])
      expect(contem(`data-situacao="${situacao}"`)).toBe(true);
  });

  it("screen text without a dash", () => {
    const textoVisivel = html.replace(/<script[\s\S]*<\/script>/, "").replace(/<style[\s\S]*<\/style>/, "");
    expect(textoVisivel.includes("—")).toBe(false);
  });

  it("is self-contained: no outside script or stylesheet", () => {
    expect(/<script[^>]+src=/i.test(html)).toBe(false);
    expect(/<link[^>]+stylesheet/i.test(html)).toBe(false);
  });

  it("talks to the portal's own API, never the product's", () => {
    expect(contem("/api/v1/")).toBe(false);
  });
});
