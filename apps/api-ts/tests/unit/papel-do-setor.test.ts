/**
 * Legacy SAC sector → new model role, who from the migration enters active, and
 * the fix for already migrated databases (memberships with level 10, which does not exist).
 * The pure rules run without a database; the fix uses the test database.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import { createProject, createUser, createWorkspace } from "@tests/helpers/factory";
import { DEFAULT_ROLES, seedWorkflowRoles } from "@utils/permissions";
import {
  NIVEL_INVALIDO_LEGADO,
  fixNiveisLegado,
  isContaDaCasa,
  isSetorDeCampo,
  resolveNivelDoSetor,
} from "@utils/papel-do-setor";

const NIVEIS_VALIDOS = DEFAULT_ROLES.map((r) => r.level);
const nivelDe = (key: string) => DEFAULT_ROLES.find((r) => r.key === key)!.level;

describe("resolveNivelDoSetor", () => {
  it.each([
    ["Gestão de Projetos", "gestor_projeto"],
    ["Diretoria", "gestor_projeto"],
    ["TI", "ti"],
    ["Tecnologia da Informação", "ti"],
    ["Gestão de Qualidade", "qualidade"],
    ["Atendimento", "atendimento"],
    ["Técnico", "atendimento"],
    ["Tecnico de campo", "atendimento"],
    ["Representante", "guest"],
    ["Consultor", "guest"],
    ["Financeiro", "atendimento"],
    ["Comercial", "atendimento"],
    ["", "atendimento"],
  ])("%s → %s", (setor, papel) => {
    expect(resolveNivelDoSetor(setor)).toBe(nivelDe(papel));
  });

  it("never returns a level that does not exist in the new model", () => {
    for (const setor of ["Financeiro", "Comercial", "RH", "Outro", "Suporte Técnico", "Representante"]) {
      expect(NIVEIS_VALIDOS).toContain(resolveNivelDoSetor(setor));
    }
  });
});

describe("isSetorDeCampo", () => {
  it("representative, consultant and technician are field roles", () => {
    expect(isSetorDeCampo("Representante Comercial")).toBe(true);
    expect(isSetorDeCampo("Consultor")).toBe(true);
    expect(isSetorDeCampo("Técnico")).toBe(true);
  });

  it("Suporte Técnico is NOT field: they are the city hall contacts", () => {
    expect(isSetorDeCampo("Suporte Técnico")).toBe(false);
  });
});

describe("isContaDaCasa", () => {
  const DOMINIO = "@qualitysistemas.com.br";

  it("internal staff with a corporate e-mail enter", () => {
    expect(isContaDaCasa("TI", "ana@qualitysistemas.com.br", DOMINIO)).toBe(true);
  });

  it("an internal sector with an outside e-mail stays out", () => {
    expect(isContaDaCasa("Suporte Técnico", "contato@prefeitura.gov.br", DOMINIO)).toBe(false);
    expect(isContaDaCasa("Financeiro", "x@gmail.com", DOMINIO)).toBe(false);
  });

  it("representative, consultant and technician enter even with a personal e-mail", () => {
    expect(isContaDaCasa("Representante", "rep@gmail.com", DOMINIO)).toBe(true);
    expect(isContaDaCasa("Técnico", "tec@hotmail.com", DOMINIO)).toBe(true);
  });

  it("a client with no in-house sector stays out", () => {
    expect(isContaDaCasa("Prefeitura", "a@b.com", DOMINIO)).toBe(false);
  });
});

describe("fixNiveisLegado", () => {
  let workspaceId: string;
  let projetoA: string;
  let projetoB: string;

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser();
    const ws = await createWorkspace(dono.id);
    workspaceId = ws.id;
    projetoA = (await createProject(ws.id, dono.id)).id;
    projetoB = (await createProject(ws.id, dono.id, { identifier: "SEGB" })).id;
    await seedWorkflowRoles(prisma, ws.id);
  });

  afterAll(() => cleanDb());

  const associar = async (wsRole: number, papeis: Record<string, number>) => {
    const u = await createUser();
    await prisma.workspaceMember.create({ data: { workspaceId, memberId: u.id, role: wsRole, isActive: true } });
    for (const [projectId, role] of Object.entries(papeis)) {
      await prisma.projectMember.create({ data: { projectId, workspaceId, memberId: u.id, role, isActive: true } });
    }
    return u.id;
  };

  it("a Manager with membership 10 in one system inherits the 18 it has in the others", async () => {
    const id = await associar(15, { [projetoA]: 18, [projetoB]: NIVEL_INVALIDO_LEGADO });
    await fixNiveisLegado(prisma, workspaceId);
    const b = await prisma.projectMember.findFirstOrThrow({ where: { projectId: projetoB, memberId: id } });
    expect(b.role).toBe(18);
    const gestor = await prisma.workflowRole.findFirstOrThrow({ where: { workspaceId, key: "gestor_projeto" } });
    expect(b.workflowRoleId).toBe(gestor.id);
  });

  it("whoever has only level 10 becomes Support in the workspace and in the systems", async () => {
    const id = await associar(NIVEL_INVALIDO_LEGADO, { [projetoA]: NIVEL_INVALIDO_LEGADO });
    const r = await fixNiveisLegado(prisma, workspaceId);
    const wm = await prisma.workspaceMember.findFirstOrThrow({ where: { workspaceId, memberId: id } });
    const pm = await prisma.projectMember.findFirstOrThrow({ where: { projectId: projetoA, memberId: id } });
    expect(wm.role).toBe(nivelDe("atendimento"));
    expect(pm.role).toBe(nivelDe("atendimento"));
    expect(r.workspaceMembers).toBeGreaterThanOrEqual(1);
  });

  it("IT with membership 10 keeps the workspace level", async () => {
    const id = await associar(12, { [projetoA]: NIVEL_INVALIDO_LEGADO });
    await fixNiveisLegado(prisma, workspaceId);
    const pm = await prisma.projectMember.findFirstOrThrow({ where: { projectId: projetoA, memberId: id } });
    expect(pm.role).toBe(12);
  });

  it("is idempotent: the second pass finds nothing more", async () => {
    const r = await fixNiveisLegado(prisma, workspaceId);
    expect(r).toEqual({ workspaceMembers: 0, projectMembers: 0 });
    expect(await prisma.projectMember.count({ where: { workspaceId, role: NIVEL_INVALIDO_LEGADO } })).toBe(0);
  });
});
