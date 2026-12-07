/**
 * Portal account administration: form reading (the error comes back on the
 * field), provisional password and the choice between an e-mail link and a
 * provisional password. Pure, no database.
 */
import { describe, expect, it } from "bun:test";
import { buildSenhaProvisoria, pickModoDeRedefinicao, readContaPayload } from "@modules/portal/contas-admin";

const capturar = (fn: () => unknown): any => {
  try {
    fn();
    return null;
  } catch (erro) {
    return erro;
  }
};

describe("readContaPayload", () => {
  it("creating: requires name, valid e-mail and 8-character password, each in its own field", () => {
    const erro = capturar(() => readContaPayload({ name: " ", email: "sem-arroba", password: "123" }, true));
    expect(erro.status).toBe(400);
    expect(erro.errors.map((e: any) => e.path).toSorted()).toEqual(["email", "name", "password"]);
    expect(erro.errors.every((e: any) => !e.message.includes("—"))).toBe(true);
  });

  it("creating: normalizes e-mail and name, systems only as strings", () => {
    expect(
      readContaPayload(
        {
          name: "  Prefeitura  ",
          email: " Contato@Prefeitura.GOV.br ",
          password: "12345678",
          entity_id: "",
          project_ids: ["a", 3, "", "b"],
        },
        true
      )
    ).toEqual({
      name: "Prefeitura",
      email: "contato@prefeitura.gov.br",
      password: "12345678",
      entityId: null,
      projectIds: ["a", "b"],
    });
  });

  it("editing: only what was sent, and an empty password does not count as a change", () => {
    expect(readContaPayload({ is_active: false, password: "" }, false)).toEqual({ isActive: false });
    expect(readContaPayload({ entity_id: null }, false)).toEqual({ entityId: null });
  });

  it("editing: empty name and invalid e-mail also come back on the field", () => {
    const erro = capturar(() => readContaPayload({ name: "", email: "x" }, false));
    expect(erro.errors.map((e: any) => e.path).toSorted()).toEqual(["email", "name"]);
  });

  it("project_ids that is not a list comes back on the field", () => {
    const erro = capturar(() => readContaPayload({ project_ids: "SIART" }, false));
    expect(erro.errors).toEqual([{ path: "project_ids", message: expect.any(String) }]);
  });
});

describe("buildSenhaProvisoria", () => {
  it("12 characters, without the ones that are confused when dictated, and different on every call", () => {
    const senhas = Array.from({ length: 50 }, buildSenhaProvisoria);
    for (const senha of senhas) {
      expect(senha).toHaveLength(12);
      expect(senha).not.toMatch(/[0O1lI]/);
    }
    expect(new Set(senhas).size).toBe(50);
  });
});

describe("pickModoDeRedefinicao", () => {
  it("with e-mail enabled, the default is the link", () => {
    expect(pickModoDeRedefinicao(undefined, true)).toBe("email");
  });

  it("without e-mail, the default is the provisional password", () => {
    expect(pickModoDeRedefinicao(undefined, false)).toBe("provisoria");
  });

  it("the administrator can request the provisional one even with e-mail", () => {
    expect(pickModoDeRedefinicao("provisoria", true)).toBe("provisoria");
  });

  it("requesting a link without e-mail configured is rejected on the field", () => {
    const erro = capturar(() => pickModoDeRedefinicao("email", false));
    expect(erro.status).toBe(400);
    expect(erro.errors[0].path).toBe("modo");
  });
});
