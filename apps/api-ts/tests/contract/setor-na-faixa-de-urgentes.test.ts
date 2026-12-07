/**
 * The URGENT band shows every open urgent of the workspace and, for each one,
 * the sector it sits in (request from the new intranet tests, 16/11/2026):
 * support saw tickets from other sectors without knowing who held them.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createIssue,
  createProject,
  createState,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

type Urgente = { id: string; setor: string | null; state: { name: string } | null };

let wsSlug: string;
let atendimento: ReturnType<typeof apiClient>;
const ids: Record<string, string> = {};

const createPessoa = async (wsId: string, key: string) => {
  const user = await createUser();
  const funcao = await prisma.workflowRole.findFirstOrThrow({ where: { workspaceId: wsId, key, deletedAt: null } });
  await prisma.workspaceMember.create({
    data: { workspaceId: wsId, memberId: user.id, role: funcao.level, workflowRoleId: funcao.id, isActive: true },
  });
  return user;
};

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  const ws = await createWorkspace(dono.id);
  wsSlug = ws.slug;
  await seedWorkflowRoles(prisma, ws.id);
  const sistema = await createProject(ws.id, dono.id, { identifier: "RECURS" });
  const [triagem, emDev, emAnalise] = await Promise.all([
    createState(sistema.id, ws.id, { name: "Triagem", group: "triage", isTriage: true }),
    createState(sistema.id, ws.id, { name: "Em Desenvolvimento", group: "started" }),
    createState(sistema.id, ws.id, { name: "Em Análise", group: "started" }),
  ]);
  const [atendente, dev] = await Promise.all([createPessoa(ws.id, "atendimento"), createPessoa(ws.id, "ti")]);
  atendimento = apiClient((await createApiToken(atendente.id)).token);

  const urgente = (stateId: string, name: string) =>
    createIssue(sistema.id, ws.id, { name, stateId, priority: "urgent", createdById: atendente.id });
  const [naTriagem, comODev, semDono] = await Promise.all([
    urgente(triagem.id, "na triagem"),
    urgente(emDev.id, "com o dev"),
    urgente(emAnalise.id, "em análise sem dono"),
  ]);
  await prisma.issueAssignee.createMany({
    data: [
      { issueId: naTriagem.id, assigneeId: atendente.id, projectId: sistema.id, workspaceId: ws.id },
      { issueId: comODev.id, assigneeId: dev.id, projectId: sistema.id, workspaceId: ws.id },
      { issueId: semDono.id, assigneeId: atendente.id, projectId: sistema.id, workspaceId: ws.id },
    ],
  });
  Object.assign(ids, { naTriagem: naTriagem.id, comODev: comODev.id, semDono: semDono.id });
});

afterAll(async () => {
  await prisma.$disconnect();
});

const readFaixa = async () => {
  const res = await atendimento.get(`/workspaces/${wsSlug}/urgent-issues/`);
  expect(res.status).toBe(200);
  return (await res.json()) as Urgente[];
};

describe("sector in the urgent band", () => {
  it("every open urgent appears, even from a system where the person has no recorded link", async () => {
    expect((await readFaixa()).map((u) => u.id).toSorted()).toEqual(Object.values(ids).toSorted());
  });

  it("in triage, the sector is the triager, not the support agent who opened it", async () => {
    expect((await readFaixa()).find((u) => u.id === ids.naTriagem)?.setor).toBe("Quality");
  });

  it("when the assignee owns the stage, the sector is theirs", async () => {
    expect((await readFaixa()).find((u) => u.id === ids.comODev)?.setor).toBe("TI");
  });

  it("without an assignee owning the stage, it is the stage owners from the matrix", async () => {
    const setor = (await readFaixa()).find((u) => u.id === ids.semDono)?.setor;
    expect(setor).toBeTruthy();
    expect(setor).not.toContain("Atendimento");
  });
});
