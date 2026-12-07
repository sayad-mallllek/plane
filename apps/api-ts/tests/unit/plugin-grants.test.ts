/** Pure rules of the role × permission grid of the plugin (no database). */
import { describe, expect, it } from "bun:test";
import {
  buildGradeDasLinhas,
  buildLinhasDaGrade,
  diffLinhasDeGrant,
  parseGradeDeGrants,
} from "@modules/plugin-registry/grants";

const FUNCOES = [
  { id: "role-ti", key: "ti", name: "TI", level: 12 },
  { id: "role-gestor", key: "gestor_projeto", name: "Gestor de Projeto", level: 18 },
];

const PERMISSOES = [
  { key: "backup-manager.view", label: "Visualizar" },
  { key: "backup-manager.admin", label: "Administrar" },
];

describe("parseGradeDeGrants", () => {
  it("accepts the grid with the declared permissions and removes duplicates", () => {
    const { grade, errors } = parseGradeDeGrants(
      { "role-ti": ["backup-manager.view", "backup-manager.view"] },
      FUNCOES,
      PERMISSOES
    );
    expect(errors).toEqual([]);
    expect(grade).toEqual({ "role-ti": ["backup-manager.view"] });
  });

  it("a role with no permission checked leaves the grid", () => {
    const { grade, errors } = parseGradeDeGrants({ "role-ti": [] }, FUNCOES, PERMISSOES);
    expect(errors).toEqual([]);
    expect(grade).toEqual({});
  });

  it("rejects a permission outside the manifest, with the row path", () => {
    const { errors } = parseGradeDeGrants({ "role-ti": ["outro.admin"] }, FUNCOES, PERMISSOES);
    expect(errors).toEqual([{ path: "grants.role-ti", message: "Unknown permission: outro.admin." }]);
  });

  it("rejects an unknown role", () => {
    const { errors } = parseGradeDeGrants({ "role-x": [] }, FUNCOES, PERMISSOES);
    expect(errors).toEqual([{ path: "grants.role-x", message: "Role not found in this workspace." }]);
  });

  it("rejects a body that is not an object", () => {
    expect(parseGradeDeGrants(null, FUNCOES, PERMISSOES).errors).toEqual([
      { path: "grants", message: "Send the permission grid by role." },
    ]);
    expect(parseGradeDeGrants([], FUNCOES, PERMISSOES).errors).toHaveLength(1);
  });

  it("an error in any row lets NOTHING be saved", () => {
    const { grade, errors } = parseGradeDeGrants(
      { "role-ti": ["backup-manager.view"], "role-x": [] },
      FUNCOES,
      PERMISSOES
    );
    expect(errors).toHaveLength(1);
    expect(grade).toEqual({});
  });
});

describe("ida e volta entre a grade da tela e as linhas gravadas", () => {
  it("the row keeps the role LEVEL, which is what the association carries", () => {
    expect(buildLinhasDaGrade({ "role-gestor": ["backup-manager.admin"] }, FUNCOES)).toEqual([
      { subjectId: "18", permission: "backup-manager.admin" },
    ]);
  });

  it("the grid comes back by role id and ignores a level with no live role", () => {
    const grade = buildGradeDasLinhas(
      [
        { subjectId: "12", permission: "backup-manager.view" },
        { subjectId: "12", permission: "backup-manager.admin" },
        { subjectId: "99", permission: "backup-manager.view" },
      ],
      FUNCOES
    );
    expect(grade).toEqual({ "role-ti": ["backup-manager.admin", "backup-manager.view"] });
  });

  it("a permission that left the manifest (new version) does not come back in the grid or lock the screen", () => {
    const grade = buildGradeDasLinhas(
      [
        { subjectId: "18", permission: "backup-manager.view" },
        { subjectId: "18", permission: "backup-manager.delete" },
      ],
      FUNCOES,
      [{ key: "backup-manager.view", label: "Ver" }]
    );
    expect(grade).toEqual({ "role-gestor": ["backup-manager.view"] });
  });
});

describe("diffLinhasDeGrant", () => {
  it("saving the same grid again changes nothing", () => {
    const linhas = [{ subjectId: "12", permission: "backup-manager.view" }];
    expect(diffLinhasDeGrant(linhas, linhas)).toEqual({ toAdd: [], toRemove: [] });
  });

  it("separa o que entra do que sai", () => {
    const { toAdd, toRemove } = diffLinhasDeGrant(
      [{ subjectId: "12", permission: "backup-manager.view" }],
      [{ subjectId: "18", permission: "backup-manager.admin" }]
    );
    expect(toAdd).toEqual([{ subjectId: "18", permission: "backup-manager.admin" }]);
    expect(toRemove).toEqual([{ subjectId: "12", permission: "backup-manager.view" }]);
  });
});
