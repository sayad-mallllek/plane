/**
 * The request the issue was born from, as the issue detail shows it: when it
 * exists, where it came from, what text and priority were requested. Pure rules,
 * no database.
 */
import { describe, expect, it } from "bun:test";
import {
  buildSolicitacaoDoChamado,
  hasSolicitacaoDeOrigem,
  pickPrioridadePedida,
  pickTextoOriginal,
  resolveOrigemDaSolicitacao,
} from "@utils/solicitacao-de-origem";

describe("hasSolicitacaoDeOrigem", () => {
  it("is true when there is a live link to the intake", () => {
    expect(hasSolicitacaoDeOrigem([{ deletedAt: null }])).toBe(true);
  });

  it("a deleted or missing link does not count", () => {
    expect(hasSolicitacaoDeOrigem([{ deletedAt: new Date() }])).toBe(false);
    expect(hasSolicitacaoDeOrigem([])).toBe(false);
    expect(hasSolicitacaoDeOrigem(undefined)).toBe(false);
  });
});

describe("resolveOrigemDaSolicitacao", () => {
  it("an issue opened by the conversation is from chat", () => {
    expect(resolveOrigemDaSolicitacao({ source: "in-app", externalSource: "chat" })).toBe("chat");
  });

  it("a request from the customer portal is from the portal", () => {
    expect(resolveOrigemDaSolicitacao({ source: "portal", externalSource: null })).toBe("portal");
  });

  it("the rest was opened in the app", () => {
    expect(resolveOrigemDaSolicitacao({ source: "in-app", externalSource: null })).toBe("app");
    expect(resolveOrigemDaSolicitacao({ source: "email", externalSource: "sac" })).toBe("app");
  });
});

describe("pickTextoOriginal", () => {
  it("uses the oldest version of the description: it holds the text from before the first edit", () => {
    expect(pickTextoOriginal({ descriptionHtml: "<p>pedido</p>" }, "<p>editado</p>")).toEqual({
      html: "<p>pedido</p>",
      isTextoAtual: false,
    });
  });

  it("without a version, the current text is the original and the panel warns", () => {
    expect(pickTextoOriginal(null, "<p>atual</p>")).toEqual({ html: "<p>atual</p>", isTextoAtual: true });
    expect(pickTextoOriginal({ descriptionHtml: null }, "<p>atual</p>")).toEqual({
      html: "<p>atual</p>",
      isTextoAtual: true,
    });
  });
});

describe("pickPrioridadePedida", () => {
  it("the first priority change stores the requested one in the previous value", () => {
    expect(pickPrioridadePedida({ oldValue: "urgent" }, "low")).toBe("urgent");
  });

  it("without a change, the current one is the requested", () => {
    expect(pickPrioridadePedida(null, "high")).toBe("high");
    expect(pickPrioridadePedida({ oldValue: null }, "high")).toBe("high");
  });
});

describe("buildSolicitacaoDoChamado", () => {
  const abertaEm = new Date("2026-10-01T12:00:00.000Z");
  const chamado = {
    name: "Erro na folha",
    priority: "low",
    descriptionHtml: "<p>editado</p>",
    externalSource: null,
    createdBy: { displayName: "Ana" },
    entity: { name: "Prefeitura de Itu" },
    portalRequest: null,
    moduleIssues: [{ module: { name: "Folha" } }],
    versions: [{ descriptionHtml: "<p>pedido</p>", name: "Erro" }],
    activities: [{ oldValue: "urgent" }],
    state: { group: "started" },
    intakeIssues: [
      {
        id: "solic-1",
        createdAt: abertaEm,
        source: "in-app",
        deletedAt: null,
        createdById: "user-ana",
        status: 1,
        vistoPeloSolicitanteEm: null,
      },
    ],
  };

  it("builds the panel with the data from when the request was opened", () => {
    expect(buildSolicitacaoDoChamado(chamado)).toEqual({
      id: "solic-1",
      aberta_em: abertaEm.toISOString(),
      aberta_por: "Ana",
      origem: "app",
      entidade: "Prefeitura de Itu",
      modulo: "Folha",
      prioridade: "urgent",
      titulo: "Erro",
      descricao_html: "<p>pedido</p>",
      is_texto_atual: false,
      aberta_por_id: "user-ana",
      is_resolvida_nao_vista: false,
    });
  });

  it("tells whether whoever opened it has not yet seen the resolved request", () => {
    const concluido = { ...chamado, state: { group: "completed" } };
    expect(buildSolicitacaoDoChamado(concluido)).toMatchObject({ is_resolvida_nao_vista: true });
    const vista = {
      ...concluido,
      intakeIssues: [{ ...chamado.intakeIssues[0]!, status: 3, vistoPeloSolicitanteEm: new Date() }],
    };
    expect(buildSolicitacaoDoChamado(vista)).toMatchObject({ is_resolvida_nao_vista: false });
  });

  it("on the portal, the opener is the customer's account", () => {
    const doPortal = {
      ...chamado,
      createdBy: null,
      portalRequest: { account: { name: "Cliente Itu" } },
      intakeIssues: [{ ...chamado.intakeIssues[0]!, source: "portal" }],
    };
    expect(buildSolicitacaoDoChamado(doPortal)).toMatchObject({ aberta_por: "Cliente Itu", origem: "portal" });
  });

  it("an issue not born from a request returns null", () => {
    expect(buildSolicitacaoDoChamado({ ...chamado, intakeIssues: [] })).toBeNull();
  });
});
