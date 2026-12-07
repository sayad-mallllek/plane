/**
 * Rules for the "Tickets per user" screen: the API sends only a sample per
 * person, so the screen needs to know when tickets were left out and how to
 * paginate the rest. Pure. Run with `bun test core/components/reports`.
 */
import { describe, expect, it } from "bun:test";
import {
  TAMANHO_DA_PAGINA,
  buildPaginacao,
  buildResumoDoUsuario,
  buildRotuloDaAmostra,
  buildRotuloVerTodos,
  isAmostraParcial,
  readTotalDoUsuario,
} from "@/components/reports/chamados-por-usuario";

const usuario = (total: number, naAmostra: number, abertos?: number, encerrados?: number) => ({
  user_id: "u1",
  name: "Davi Dev",
  total,
  chamados_total: total,
  abertos,
  encerrados,
  chamados: Array.from({ length: naAmostra }, (_, i) => ({ id: `c${i}` })),
});

describe("readTotalDoUsuario", () => {
  it("uses the filter total, not the sample size", () => {
    expect(readTotalDoUsuario(usuario(4000, 25))).toBe(4000);
  });

  it("without chamados_total, falls back to total and then to the sample", () => {
    expect(readTotalDoUsuario({ total: 7, chamados: [] })).toBe(7);
    expect(readTotalDoUsuario({ chamados: [{ id: "a" }, { id: "b" }] })).toBe(2);
  });
});

describe("isAmostraParcial", () => {
  it("only warns when tickets were left outside the sample", () => {
    expect(isAmostraParcial(usuario(4000, 25))).toBe(true);
    expect(isAmostraParcial(usuario(25, 25))).toBe(false);
    expect(isAmostraParcial(usuario(0, 0))).toBe(false);
  });
});

describe("labels", () => {
  it("the button says how many tickets it will open", () => {
    expect(buildRotuloVerTodos(usuario(4000, 25))).toBe("View all 4000 tickets");
  });

  it("the sample says what is being shown", () => {
    expect(buildRotuloDaAmostra(usuario(4000, 25))).toBe("Showing the 25 most recent tickets of 4000.");
  });

  it("the summary adds open and closed when the API sent them", () => {
    expect(buildResumoDoUsuario(usuario(30, 25, 18, 12))).toBe("30 ticket(s) · 18 open · 12 closed");
    expect(buildResumoDoUsuario(usuario(30, 25))).toBe("30 ticket(s)");
  });

  it("no text on the screen uses an em dash", () => {
    const textos = [
      buildRotuloVerTodos(usuario(4000, 25)),
      buildRotuloDaAmostra(usuario(4000, 25)),
      buildResumoDoUsuario(usuario(30, 25, 18, 12)),
      buildPaginacao(4000, 2).rotulo,
    ];
    expect(textos.some((t) => t.includes("—"))).toBe(false);
  });
});

describe("buildPaginacao", () => {
  it("paginates 50 at a time by default", () => {
    expect(TAMANHO_DA_PAGINA).toBe(50);
    expect(buildPaginacao(120, 1)).toEqual({
      pagina: 1,
      totalPaginas: 3,
      temAnterior: false,
      temProxima: true,
      rotulo: "Page 1 of 3",
    });
    expect(buildPaginacao(120, 3)).toMatchObject({ temAnterior: true, temProxima: false });
  });

  it("a single page when there is nothing or everything fits", () => {
    expect(buildPaginacao(0, 1)).toMatchObject({ totalPaginas: 1, temAnterior: false, temProxima: false });
    expect(buildPaginacao(50, 1)).toMatchObject({ totalPaginas: 1, temProxima: false });
  });

  it("respects a different page size", () => {
    expect(buildPaginacao(25, 2, 10)).toMatchObject({ totalPaginas: 3, temAnterior: true, temProxima: true });
  });
});
