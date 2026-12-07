/**
 * The request modal (the same one used via the chat conversation and the
 * "New request" button): what it sends to the API and what is missing to submit.
 */
import { describe, expect, it } from "bun:test";
import {
  buildPedidoDaSolicitacao,
  findPendenciaDaSolicitacao,
  readErroDoCampoDaSolicitacao,
  type FormularioDaSolicitacao,
} from "@/components/solicitacao/formulario-da-solicitacao";

const FORMULARIO: FormularioDaSolicitacao = {
  projectId: "p1",
  titulo: "  Guia não emite  ",
  moduloId: "",
  entidadeId: "",
  complementoHtml: "<p></p>",
  clienteParado: false,
  assetIds: [],
};

describe("buildPedidoDaSolicitacao", () => {
  it("sends a clean title, no priority and no entity when nothing was chosen", () => {
    expect(buildPedidoDaSolicitacao(FORMULARIO)).toEqual({
      projectId: "p1",
      dados: { name: "Guia não emite", priority: "none", entity_id: null },
      assetIds: [],
    });
  });

  it("images pasted into the complement go as files to link to the ticket", () => {
    const pedido = buildPedidoDaSolicitacao({ ...FORMULARIO, assetIds: ["a1", "a2"] });
    expect(pedido.assetIds).toEqual(["a1", "a2"]);
  });

  it("a stalled customer becomes urgent priority", () => {
    expect(buildPedidoDaSolicitacao({ ...FORMULARIO, clienteParado: true }).dados.priority).toBe("urgent");
  });

  it("carries module, entity and the rich complement when filled", () => {
    const pedido = buildPedidoDaSolicitacao({
      ...FORMULARIO,
      moduloId: "m1",
      entidadeId: "e1",
      complementoHtml: "<p>Versão <strong>3</strong></p>",
    });
    expect(pedido.dados).toEqual({
      name: "Guia não emite",
      priority: "none",
      module_id: "m1",
      entity_id: "e1",
      description_html: "<p>Versão <strong>3</strong></p>",
    });
  });

  it("a complement with only spaces is not sent", () => {
    expect(buildPedidoDaSolicitacao({ ...FORMULARIO, complementoHtml: "<p> </p>" }).dados).not.toHaveProperty(
      "description_html"
    );
  });
});

describe("findPendenciaDaSolicitacao", () => {
  const COMPLETO = { ...FORMULARIO, entidadeId: "e1", complementoHtml: "<p>Erro ao emitir.</p>" };
  const AVULSA = { isDescricaoObrigatoria: true };
  const PELO_CHAT = { isDescricaoObrigatoria: false };

  it("without a system, asks for the system", () => {
    expect(findPendenciaDaSolicitacao({ ...COMPLETO, projectId: "" }, AVULSA)).toBe("Choose the system.");
  });

  it("without a title, asks for the title", () => {
    expect(findPendenciaDaSolicitacao({ ...COMPLETO, titulo: "  " }, AVULSA)).toBe("Enter the title.");
  });

  it("without an entity, asks for the entity, via the conversation too", () => {
    expect(findPendenciaDaSolicitacao({ ...COMPLETO, entidadeId: "" }, AVULSA)).toBe("Choose the entity.");
    expect(findPendenciaDaSolicitacao({ ...COMPLETO, entidadeId: "" }, PELO_CHAT)).toBe("Choose the entity.");
  });

  it("in the standalone form, an empty description asks for the customer's problem", () => {
    for (const vazia of ["<p></p>", "<p> </p><p><br></p>", "<p>&nbsp;</p>"]) {
      expect(findPendenciaDaSolicitacao({ ...COMPLETO, complementoHtml: vazia }, AVULSA)).toBe(
        "Describe the customer's problem."
      );
    }
  });

  it("a pasted image counts as a description", () => {
    const comImagem = { ...COMPLETO, complementoHtml: '<image-component src="a1"></image-component>' };
    expect(findPendenciaDaSolicitacao(comImagem, AVULSA)).toBeUndefined();
  });

  it("via the conversation the description is the transcript: it is not required", () => {
    expect(findPendenciaDaSolicitacao({ ...COMPLETO, complementoHtml: "<p></p>" }, PELO_CHAT)).toBeUndefined();
  });

  it("with everything filled in, nothing is missing", () => {
    expect(findPendenciaDaSolicitacao(COMPLETO, AVULSA)).toBeUndefined();
  });
});

describe("readErroDoCampoDaSolicitacao", () => {
  it("returns the message of the field rejected by the API", () => {
    const erros = [{ path: "entity_id", message: "A entidade não foi encontrada neste espaço." }];
    expect(readErroDoCampoDaSolicitacao(erros, "entity_id")).toBe("A entidade não foi encontrada neste espaço.");
    expect(readErroDoCampoDaSolicitacao(erros, "module_id")).toBeUndefined();
  });
});
