/**
 * Values the Contact registration opens with. In a new registration, what is already
 * known from the conversation (name, email and phone the customer gave) goes into the
 * form; when editing, the registration wins. Run with
 * `bun test core/components/entity-contacts`.
 */
import { describe, expect, it } from "bun:test";
import type { TEntityContact } from "@plane/types";
import { buildFormularioInicial } from "@/components/entity-contacts/formulario-do-contato";

const SUGESTAO = { name: "Maria", email: "maria@prefeitura.ms.gov.br", phone: "5567999990000" };

describe("buildFormularioInicial", () => {
  it("new registration starts with the conversation's name, email and phone", () => {
    const form = buildFormularioInicial({ contact: null, entityId: "ent-1", sugestao: SUGESTAO });
    expect(form).toMatchObject({
      name: "Maria",
      email: "maria@prefeitura.ms.gov.br",
      phone: "(67) 99999-0000",
      entity_id: "ent-1",
    });
  });

  it("without a suggestion the new registration starts empty", () => {
    const form = buildFormularioInicial({ contact: null, entityId: "", sugestao: {} });
    expect(form).toMatchObject({ name: "", email: "", phone: "", entity_id: "" });
  });

  it("when editing, the registration wins and the suggestion overwrites nothing", () => {
    const contato = { id: "c-1", name: "Maria Silva", email: "", phone: "6733334444" } as TEntityContact;
    const form = buildFormularioInicial({ contact: contato, entityId: "", sugestao: SUGESTAO });
    expect(form).toMatchObject({ name: "Maria Silva", email: "", phone: "6733334444" });
  });
});
