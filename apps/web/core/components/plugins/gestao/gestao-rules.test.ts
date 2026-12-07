import { describe, expect, it } from "bun:test";
import {
  contarPermissoesDaFuncao,
  isMarcadoNaGrade,
  readErrosDeCampo,
  toggleNaGrade,
} from "@/components/plugins/gestao/gestao-rules";

describe("role × permission grid", () => {
  const grade = { "role-ti": ["backup-manager.view"] };

  it("says what is checked", () => {
    expect(isMarcadoNaGrade(grade, "role-ti", "backup-manager.view")).toBe(true);
    expect(isMarcadoNaGrade(grade, "role-ti", "backup-manager.admin")).toBe(false);
    expect(isMarcadoNaGrade(grade, "role-gestor", "backup-manager.view")).toBe(false);
  });

  it("checks without touching the received grid", () => {
    const nova = toggleNaGrade(grade, "role-ti", "backup-manager.admin");
    expect(nova["role-ti"]).toEqual(["backup-manager.view", "backup-manager.admin"]);
    expect(grade["role-ti"]).toEqual(["backup-manager.view"]);
  });

  it("unchecks and removes the role that became empty", () => {
    expect(toggleNaGrade(grade, "role-ti", "backup-manager.view")).toEqual({});
  });

  it("checks on a role that had nothing yet", () => {
    expect(toggleNaGrade({}, "role-gestor", "backup-manager.view")).toEqual({
      "role-gestor": ["backup-manager.view"],
    });
  });

  it("counts what each role received", () => {
    expect(contarPermissoesDaFuncao(grade, "role-ti")).toBe(1);
    expect(contarPermissoesDaFuncao(grade, "role-gestor")).toBe(0);
  });
});

describe("readErrosDeCampo", () => {
  it("reads the errors the API returns, by path", () => {
    const erro = { errors: [{ path: "file", message: "Envie uma versão maior." }] };
    expect(readErrosDeCampo(erro)).toEqual({ file: "Envie uma versão maior." });
  });

  it("reads the errors wrapped in the axios response", () => {
    const erro = { response: { data: { errors: [{ path: "grants.role-ti", message: "Permissão desconhecida." }] } } };
    expect(readErrosDeCampo(erro)).toEqual({ "grants.role-ti": "Permissão desconhecida." });
  });

  it("with no error list, `detail` becomes the whole-form error", () => {
    expect(readErrosDeCampo({ detail: "Plugin não encontrado." })).toEqual({ "": "Plugin não encontrado." });
  });

  it("an error with no known shape becomes a single message", () => {
    expect(readErrosDeCampo(new Error("falhou"))).toEqual({ "": "Could not complete. Try again." });
    expect(readErrosDeCampo(null)).toEqual({ "": "Could not complete. Try again." });
  });
});
