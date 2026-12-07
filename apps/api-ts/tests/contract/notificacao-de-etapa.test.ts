/**
 * Notify whoever has to act when the issue changes stage.
 *
 * The board only tells the story to whoever is looking: TI sent it to Em Teste
 * and Qualidade was not told; Qualidade sent it back with an error and the
 * developer found out by chance. These tests pin down both directions.
 *
 * The sector that owns each stage comes from the transitions configured under
 * Roles — the owner is whoever can LEAVE it —, so the fixture creates the same
 * rules as operations.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import { apiClient, createApiToken, createProject, createUser, createWorkspace } from "@tests/helpers/factory";
import { defaultRoleForLevel } from "@utils/permissions";

const TI = 12;
const QUALIDADE = 8;

describe("TestStageChangeNotification", () => {
  let devClient: ReturnType<typeof apiClient>;
  let qaClient: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let projectId: string;
  let devId: string;
  let qaId: string;
  let qaSemChamadoId: string;
  const estados: Record<string, string> = {};

  const criarEstado = async (nome: string, group: string, sequence: number) => {
    const s = await prisma.state.create({
      data: { name: nome, slug: nome.toLowerCase().replace(/\s+/g, "-"), group, projectId, workspaceId: wsId, sequence },
    });
    estados[nome] = s.id;
  };

  const mover = (cliente: ReturnType<typeof apiClient>, issueId: string, nome: string) =>
    cliente.patch(`/workspaces/${wsSlug}/projects/${projectId}/issues/${issueId}/`, { state_id: estados[nome] });

  const avisosSobre = (issueId: string) =>
    prisma.notification.findMany({ where: { issueId, triggered: "state" }, select: { receiverId: true, title: true } });

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser({ email: "dono-notif@plane.test" });
    const ws = await createWorkspace(dono.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    projectId = (await createProject(ws.id, dono.id)).id;

    await criarEstado("Em Desenvolvimento", "started", 1);
    await criarEstado("Em Teste", "started", 2);

    const papeis: Record<string, string> = {};
    for (const [key, level] of [
      ["ti", TI],
      ["qualidade", QUALIDADE],
    ] as const) {
      // Real role permissions: with an empty list the PATCH does not even reach
      // the transition check — it stops at 403 for lacking edit permission.
      const r = await prisma.workflowRole.create({
        data: { workspaceId: wsId, key, name: key, level, permissions: defaultRoleForLevel(level).permissions, isSystem: true },
      });
      papeis[key] = r.id;
    }
    // Owner of the stage = whoever can leave it.
    await prisma.roleStateTransition.createMany({
      data: [
        { roleId: papeis.ti!, workspaceId: wsId, fromGroup: "started", fromStateName: "Em Desenvolvimento", toGroup: "started", toStateName: "Em Teste", allowed: true },
        { roleId: papeis.qualidade!, workspaceId: wsId, fromGroup: "started", fromStateName: "Em Teste", toGroup: "started", toStateName: "Em Desenvolvimento", allowed: true },
      ],
    });

    const entrar = async (email: string, role: number, roleId: string) => {
      const u = await createUser({ email });
      await prisma.workspaceMember.create({ data: { workspaceId: wsId, memberId: u.id, role, isActive: true, workflowRoleId: roleId } });
      await prisma.projectMember.create({
        data: { projectId, workspaceId: wsId, memberId: u.id, role, isActive: true, workflowRoleId: roleId },
      });
      return u.id;
    };
    devId = await entrar("dev-notif@plane.test", TI, papeis.ti!);
    qaId = await entrar("qa-notif@plane.test", QUALIDADE, papeis.qualidade!);
    qaSemChamadoId = await entrar("qa2-notif@plane.test", QUALIDADE, papeis.qualidade!);

    devClient = apiClient((await createApiToken(devId)).token);
    qaClient = apiClient((await createApiToken(qaId)).token);
  });

  afterAll(() => cleanDb());

  const criarChamado = async (sequencia: number, estado: string, responsaveis: string[]) => {
    const i = await prisma.issue.create({
      data: { projectId, workspaceId: wsId, name: `Chamado ${sequencia}`, sequenceId: sequencia, stateId: estados[estado] },
    });
    for (const assigneeId of responsaveis) {
      await prisma.issueAssignee.create({ data: { issueId: i.id, assigneeId, workspaceId: wsId, projectId } });
    }
    return i;
  };

  it("TI sends it to Em Teste: Qualidade is notified", async () => {
    const chamado = await criarChamado(301, "Em Desenvolvimento", [devId]);
    expect((await mover(devClient, chamado.id, "Em Teste")).status).toBe(200);

    const avisos = await avisosSobre(chamado.id);
    const quem = avisos.map((a) => a.receiverId);
    expect(quem).toContain(qaId);
    expect(quem).toContain(qaSemChamadoId);
    expect(avisos[0]?.title).toBe("Em Desenvolvimento → Em Teste");
  });

  it("Qualidade sends it back with an error: the TI assignee is notified", async () => {
    const chamado = await criarChamado(302, "Em Teste", [devId]);
    expect((await mover(qaClient, chamado.id, "Em Desenvolvimento")).status).toBe(200);

    const quem = (await avisosSobre(chamado.id)).map((a) => a.receiverId);
    expect(quem).toContain(devId);
  });

  it("whoever moved it does not receive a notification about their own move", async () => {
    const chamado = await criarChamado(303, "Em Desenvolvimento", [devId]);
    await mover(devClient, chamado.id, "Em Teste");

    expect((await avisosSobre(chamado.id)).map((a) => a.receiverId)).not.toContain(devId);
  });

  it("with an assignee from the destination sector, the whole sector is not disturbed", async () => {
    // qaId is already an assignee: only they need to know, not all of Qualidade.
    const chamado = await criarChamado(304, "Em Desenvolvimento", [devId, qaId]);
    await mover(devClient, chamado.id, "Em Teste");

    const quem = (await avisosSobre(chamado.id)).map((a) => a.receiverId);
    expect(quem).toContain(qaId);
    expect(quem).not.toContain(qaSemChamadoId);
  });

  it("a deactivated assignee does not receive a notification", async () => {
    // The migration left external contacts as assignees of old issues.
    const externo = await createUser({ email: "externo-notif@plane.test" });
    await prisma.user.update({ where: { id: externo.id }, data: { isActive: false } });
    const chamado = await criarChamado(306, "Em Desenvolvimento", [devId, externo.id]);
    await mover(devClient, chamado.id, "Em Teste");

    expect((await avisosSobre(chamado.id)).map((a) => a.receiverId)).not.toContain(externo.id);
  });

  it("editing the issue without changing stage does not generate a notification", async () => {
    const chamado = await criarChamado(305, "Em Desenvolvimento", [devId, qaId]);
    await devClient.patch(`/workspaces/${wsSlug}/projects/${projectId}/issues/${chamado.id}/`, { name: "Outro título" });

    expect(await avisosSobre(chamado.id)).toHaveLength(0);
  });
});
